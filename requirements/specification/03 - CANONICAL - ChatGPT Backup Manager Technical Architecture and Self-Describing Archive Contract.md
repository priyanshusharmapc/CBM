# 03 - CANONICAL - ChatGPT Backup Manager Technical Architecture and Self-Describing Archive Contract

Source: https://docs.google.com/document/d/1yWOYoEETNYGC0CA79vM_iXKeL591pybZZx1R4JhoZx0
Drive ID: 1yWOYoEETNYGC0CA79vM_iXKeL591pybZZx1R4JhoZx0
Snapshot: 2026-10-12; native revision recorded in SOURCES.json.
Amended: 2026-11-28 (Output Set v2 - five outputs; spec 05 section 43 and registry section 22 are authoritative).

R0 - SEMANTIC IDENTITY TITLE
CHATGPT BACKUP MANAGER TECHNICAL ARCHITECTURE AND SELF-DESCRIBING ARCHIVE CONTRACT
PRIMARY SPECIFICATION DOMAIN: Archive Protocol and Data Contracts
RELATED SPECIFICATION DOMAIN: Runtime Architecture and Subsystems
Greenfield System Boundaries, Canonical Identities, Transactional Local Persistence, and External-Harness Interoperability

COMPACT METADATA
Artifact Type: Technical Architecture / Engineering Specification
Canonical Status: Working Canonical Baseline
Scope: Internal architecture and durable local archive contract
Parent Index: ChatGPT Backup Manager Greenfield Canonical Specification Set
Source Lineage: Explicit external-harness interoperability requirement; local-first decision; legacy archive behavior as evidence; Third MASTER path/state/failure findings
Navigator/LLM Archiver Boundary: selected deterministic-index, manifest, semantic-sidecar and AI-handoff concepts are adapted where explicitly specified; project-specific Navigator ontology/interpretive systems are not copied wholesale

R1 - COMPRESSED CANONICAL INDEX
System boundary: acquisition, scheduling, validation, run state, archive transactions, transformation, integrity, verification, logging, UI projection.
Canonical identities: conversation ID, Project ID, Source/file ID, stable attachment identity.
Archive contract: the archive carries schemas and deterministic rules needed by independent tools.
Producer-neutral acceptance: contract-conforming external content can become equal accepted state.
Physical layout: General, Projects, Sources, Attachments, record manifests, system schemas, integrity, issues, logs, transactions, catalog, manifest, completion marker.
Transaction model: prepare -> stage -> validate -> derive -> hash -> index -> verify -> commit -> cleanup.
Crash safety: prior committed state remains authority until replacement commit.
Catalog vs manifest: catalog is accepted long-lived corpus; manifest is run/checkpoint state.
Path planner: plans all descendants, not merely core conversation files.
Integrity: SHA-256 baseline plus semantic verification.
Official export compatibility: archive architecture must be able to ingest a permitted official OpenAI export producer.
Browser-local state: convenience only, not accepted archive authority.

R2 - CANONICAL SINGLE-SENTENCE ESSENCE
The architecture separates browser acquisition from a self-describing transactional local archive whose canonical IDs, schemas, path rules, hashes, record manifests, issue state, and verification contracts allow the userscript or an independent harness to create, repair, reorganize, and later recognize the same accepted corpus without hidden implementation-only knowledge.

R3 - CANONICAL PARAGRAPH
The greenfield system is modular around one durable truth boundary: the accepted local archive. Remote inventory and browser integration can change over time, but canonical conversation IDs, Project IDs, contract-governed path allocation, source-faithful files, cryptographic integrity, transactional revision promotion, the SQLite Archive Index, durable run/problem ledgers, and independent verification keep the archive coherent. The userscript is therefore an archive producer and operator rather than the archive's sole authority. An external harness can read the self-describing Archive System documentation, query the same SQLite index, derive or refresh revision-bound R0-R4 semantic projections, generate or repair contract-conforming artifacts where authorized, and commit validated changes so the userscript later sees ordinary accepted archive state rather than foreign special cases. The architecture prevents partial mutations or truncated candidates from becoming accepted, separates conversation source evidence from deterministic derivatives and semantic projections, distinguishes long-lived archive/index truth from per-run execution reports, and keeps browser-private storage as convenience rather than recovery-critical authority.

R4 - ONE-PAGE MENTAL MODEL
Core dataflow:
Permitted Source -> Scheduler -> Acquisition -> Raw Validator -> Compare Against Accepted Revision -> Stage Candidate -> Normalize -> Render reading copies (Markdown, DOCX) and Full Fidelity Markdown -> Hash/Verify -> SQLite Archive Index Commit -> Semantic Work Cue -> Promote Current Revision -> Safe Retention Prune.
Core accepted archive:
General/
Projects/
Archive System/
Index/Archive Index.sqlite
_integrity/
_issues/
_logs/
_transactions/
BACKUP_COMPLETE.json
Conversation folder model:
current Raw/Normalized/Markdown/DOCX at conversation root;
Attachments/ for immutable provider-ID-keyed attachment objects;
Revisions/Revision <NNNN>/ for retained prior accepted Raw revisions;
Revisions/Rejected Candidates/ for suspicious non-accepted candidates.
Identity:
conversation_id != folder name
project_id != Project display name
source_id != Source filename
attachment identity != attachment display filename
Authority:
stored Raw Conversation JSON = conversation source evidence;
SQLite Archive Index = durable physical-semantic inventory, revision, relationship and work-state authority;
R0-R4 semantic rows = source-bound harness-derived projections for exact accepted revisions;
producer identity = provenance/audit information, while contract conformance + verification governs acceptance.
Revision rule:
accepted Raw changes force full regeneration of current deterministic derivatives; the latest three accepted complete Raw revisions are retained in total, counting current root Raw plus up to two prior Revisions/ folders.

Conversation promotion commits are independent per conversation: once a conversation has fully committed accepted Raw, required derivatives, SQLite/index state, verification, and completion evidence, a later object's failure, cancellation, retry exhaustion, or corruption cannot roll back that committed conversation. Run-level status records partial completion separately from per-conversation accepted commit state.
Semantic rule:
each accepted revision has its own R0-R4 slot; older semantics remain historically valid, while missing newer derivations create measurable semantic lag rather than silently pretending to be current.
Crash rule:
uncommitted staged replacement never silently replaces prior accepted state; pruning occurs only after promotion closure and may leave extra history rather than too little.
Interoperability rule:
any authorized tool that can read the self-describing Archive System, obey deterministic/semantic ownership, perform a compliant transaction, and pass verification can produce accepted archive/index state.
R5 - CANONICAL DEEP INDEX
1. System context and boundaries
2. Major components and interfaces
3. Canonical identities
4. Archive physical layout
5. Embedded archive contract
6. Per-conversation record manifest
7. Catalog
8. Run manifest/checkpoint
9. Issue registry
10. Integrity layer
11. Transaction model
12. Crash tolerance and recovery
13. External harness protocol
14. External reorganization and path independence
15. Path planning and collisions
16. Project Sources and attachments
17. Remote-missing retention
18. Protected/rejected candidates
19. Browser-local state
20. Official export ingestion compatibility
21. Locking/single-writer behavior
22. Contract versioning and migrations
23. Local terminology registry
24. Architecture invariants and verification

R6 - FULL CANONICAL ARTIFACT

1. SYSTEM CONTEXT
The product operates between permitted ChatGPT/OpenAI conversation sources and a local filesystem archive.

The archive is the durable core.

Acquisition mechanisms are adapters.

2. MAJOR COMPONENTS
Application Shell
- startup;
- ChatGPT sidebar integration;
- route observation;
- operation gate;
- dependency wiring.

Settings Registry
- defaults;
- schema;
- migration;
- persistence;
- effective values.

Capability and Compliance Gate
- controls which source adapters are enabled.

Inventory Scanner
- discovers descriptors and scopes.

Request Scheduler
- owns all remote request pacing and retry timing.

Acquisition Engine
- conversation detail;
- attachments;
- Project Sources.

Raw Conversation Validator
- identity;
- mapping/tree;
- current node;
- structural safety.

Run State Machine
- selected objects;
- states;
- retries;
- outcome.

Archive Path Planner
- deterministic paths;
- collision;
- path budget.

Archive Transaction Manager
- staging;
- commit;
- rollback/recovery.

Transformation Engine
- normalized JSON;
- Markdown;
- DOCX.

Integrity Engine
- hashes and file checks.

Catalog Manager
- durable accepted corpus inventory.

Manifest Manager
- current/last run checkpoint.

Issue Registry
- cross-run Problems including HTTP 500.

Forensic Logger
- structured troubleshooting evidence.

Independent Verifier
- archive and conversion validation.

UI State Projection
- renders canonical state.

3. CANONICAL CONVERSATION IDENTITY
conversation_id is the identity.

Title may change.
Folder may move.
Project membership may change.
Producer may change.

None of those create a new conversation identity by themselves.

4. PROJECT IDENTITY
project_id is canonical Project identity.

Project name is presentation.

5. PROJECT SOURCE IDENTITY
Use stable service file/source ID where available.

If identity is only Project-scoped, use the contract-defined Project + Source identity tuple.

6. ATTACHMENT IDENTITY
Prefer stable service-provided file/asset identity.

If the source does not provide a globally stable single ID, the archive contract defines a deterministic composite using canonical source coordinates.

The exact composite is frozen in implementation planning after fixture analysis.

7. ARCHIVE PHYSICAL LAYOUT
Baseline semantic layout:
Exported ChatGPT Conversations/
  General/
    <Conversation Title>/
      Conversation.md
      Conversation.docx
      Conversation - Full Fidelity.md
      Raw Conversation.json
      Normalized Conversation.json
      Attachments/
      Revisions/
        Revision <NNNN>/
          Raw Conversation.json
          revision-manifest.json
        Rejected Candidates/
  Projects/
    <Project Name>/
      Project Attachments/
      Project Sources/
      Conversations/
        <Conversation Title>/
          Conversation.md
          Conversation.docx
          Conversation - Full Fidelity.md
          Raw Conversation.json
          Normalized Conversation.json
          Attachments/
          Revisions/
            Revision <NNNN>/
              Raw Conversation.json
              revision-manifest.json
            Rejected Candidates/
  Archive System/
    START HERE and Archive Contract documentation
    SQLite/schema/harness/source-methodology resources
  Index/
    Archive Index.sqlite
    deterministic projections and semantic work-queue views
  _integrity/
    archive-integrity.json
    file-hash records
    verification/
  _issues/
    issues.json
    server-error-conversations.json
    human-readable-problem-report.md
  _logs/
    forensic sessions and indexes
  _transactions/
    active/incomplete transaction state when required
  _manifest.json
  _errors.json
  BACKUP_COMPLETE.json
Exact filenames remain subject to Spec Kit planning, but each semantic layer is required.
8. EMBEDDED ARCHIVE CONTRACT
The archive must describe itself.
Archive System/ contains the human-readable and machine-readable contract material needed by a fresh human or external harness.
Required contract knowledge includes:
- archive/schema versions;
- canonical identity rules;
- canonical filesystem hierarchy and title sanitization;
- path allocation and collision/versioning behavior;
- Project, Project Source, attachment, and revision placement;
- required current output set and Full Fidelity meaning;
- SQLite Archive Index schema and deterministic/semantic ownership boundaries;
- revision/increment and semantic-staleness rules;
- accepted/rejected candidate semantics;
- attachment identity/non-versioning behavior;
- hash/integrity algorithms;
- transaction, recovery, and completion states;
- renderer/verifier contract versions;
- migration compatibility;
- source-methodology lineage and Source Register.
An external harness must not need the userscript source code or prior chat context to understand or safely operate the archive.

9. PER-CONVERSATION INDEX RECORD
No standalone _record.json is required inside the clean conversation folder.
Deterministic per-conversation and per-revision state is stored in the SQLite Archive Index, primarily through conversations, conversation_revisions, assets, semantic rows, verification state, and related ledger tables.
The filesystem conversation folder remains human-readable and contains current Raw/Normalized/Markdown/DOCX outputs plus Attachments/ and Revisions/.
Optional TSV/JSONL/Markdown index projections may expose the same metadata for portability, but they are read-only projections rather than independent authority.

10. ARCHIVE INDEX DATABASE
Index/Archive Index.sqlite is the durable cross-run physical-semantic index authority.
It owns or references:
- accepted canonical conversation/Project/source identities;
- current accepted path;
- current accepted revision and increment counters;
- Raw/Normalized/output hashes and structural counts;
- Project relations;
- attachment and Project Source relationships;
- source/content/asset completeness;
- verification and problem state;
- remote visibility/observation state;
- deterministic revision history metadata;
- revision-bound R0-R4 semantic slots, provenance, currentness, and semantic lag;
- contract/schema compatibility;
- producer/harness audit fields.
SQLite does not contain the substantive Raw JSON, Markdown, DOCX, attachment bytes, or Project Source bytes themselves; it stores their identities, locations, hashes, relationships, and state.
The Archive Index is not the same as the last run.

11. RUN MANIFEST AND EXECUTION REPORT
Per-run state is durable but separate from the long-lived Archive Index.
The runs/run_objects/problem/verification/log surfaces record:
- run ID and mode;
- start/end time;
- selected objects;
- progress and terminal state;
- accepted/unchanged/repaired/rejected results;
- retries/cooldowns/HTTP failures;
- collisions and automatic Version N decisions;
- output generation and verification outcomes;
- SQLite/index commit result;
- forensic-log locator.
Optional human-readable or machine-readable run-report projections may be generated, but they do not replace the SQLite Archive Index.

12. INDEX / RUN / FILE AUTHORITY SEPARATION
Raw Conversation.json is the stored source evidence for a conversation revision.
Normalized JSON and Markdown/DOCX are deterministic derivatives.
Archive Index.sqlite is the durable inventory, lifecycle, relationship, revision, semantic-work, and navigation authority.
Run reports describe one execution attempt.
Attachments and Project Sources remain filesystem objects with index records.
No run manifest, projection, or SQLite row may silently replace or rewrite underlying source evidence.
13. ISSUE REGISTRY
_issues stores durable problems.

Dedicated server-error-conversations.json records persistent 5xx conversation failures.

Issue resolution preserves history.

14. PRODUCER-NEUTRAL AUTHORITY
Producer examples:
browser-userscript
official-export-ingestor
external-harness
manual-recovery-import
migration-tool

The archive may preserve producer type.

Acceptance does not depend on producer type.

15. EXTERNAL HARNESS PROTOCOL
A conforming harness:
1. reads archive contract;
2. reads current catalog revision;
3. validates incoming conversation identity;
4. validates raw data;
5. determines General/Project placement;
6. allocates valid path;
7. opens transaction;
8. stages raw JSON;
9. generates normalized JSON;
10. generates Markdown;
11. generates DOCX;
12. incorporates supplied attachments/Sources;
13. calculates hashes;
14. writes _record;
15. updates catalog/issues/integrity staging;
16. runs independent verification;
17. commits;
18. resolves relevant persistent problem record.

After commit, the userscript recognizes the object as accepted.

16. MANUAL RECOVERY EXAMPLE
A conversation appears in ChatGPT UI but conversation-detail acquisition repeatedly returns HTTP 500.

The issue registry preserves title and ID.

The user later obtains valid conversation JSON through a permitted manual route.

An external harness imports it using the archive contract.

The harness generates all mandatory artifacts and verifies them.

The issue becomes externally recovered/resolved.

The next userscript Sync does not redownload it merely because the producer was not the userscript.

17. TRANSACTION STATES
Conceptual states:
PREPARED
STAGED
VALIDATED
DERIVED
INTEGRITY_READY
INDEX_READY
VERIFIED
COMMITTED
CLEANED

Failure/recovery states:
ABORTED
INTERRUPTED
RECOVERABLE
QUARANTINED

Names may be adjusted in planning; semantics are mandatory.

18. TRANSACTION INVARIANT
Prior accepted state remains authoritative until replacement commit.

A crash midway cannot silently make half-written files current.

19. TRANSACTION SEQUENCE
prepare
-> validate target/revision
-> stage new raw state
-> generate required derivatives
-> compute integrity
-> stage record/catalog changes
-> independent verify
-> commit accepted metadata
-> clean superseded staging

20. CRASH TOLERANCE
After crash:
- previous committed state remains valid;
- staged new files remain explicitly nonaccepted;
- incomplete transaction is discoverable;
- no BACKUP_COMPLETE marker is falsely issued;
- recovery may clean or continue the local transaction;
- remote requests do not auto-resume.

21. PATH IDENTITY SEPARATION
Path is mutable placement.

An external harness may reorganize folders if it updates contract-governed metadata transactionally and verification passes.

The system must not rediscover identity from folder title when canonical metadata exists.

22. PATH PLANNER
The planner budgets full descendant paths before committing a conversation folder name.

Budget must include:
- _record.json;
- raw JSON;
- normalized JSON;
- Markdown;
- DOCX;
- attachment filenames;
- rejected-candidate history;
- Project Source paths;
- collision suffixes.

A path is invalid if only the core conversation file fits.

23. COLLISION BEHAVIOR
Duplicate titles are normal.

True collisions use the accepted ten-second user decision flow; unanswered collisions allocate the next non-overwriting Version N path and persist/report the outcome. Same canonical identity at the same path is an update, not a collision.

Collision resolution itself must remain inside path budget.

24. WINDOWS/FILESYSTEM SAFETY
Sanitize:
- invalid path characters;
- reserved device names;
- trailing dots/spaces;
- empty segments.

Preserve as much readable title as possible.

25. PROJECT SOURCES
Projects may contain hundreds of Sources.

Source storage supports:
- duplicate display names;
- unavailable files;
- large files;
- long names;
- same-size changed files detected through hash/revision where possible;
- incremental repair.

26. ATTACHMENTS
Conversation attachments are associated with canonical conversation/message coordinates.

Attachment storage records identity and expected metadata.

27. REMOTE-MISSING RETENTION
Remote missing does not delete accepted local content.

Catalog records:
- last observed remote;
- current remote visibility state;
- accepted local path.

28. REJECTED CANDIDATES
Suspicious replacement candidates may be preserved separately.

They remain nonaccepted until policy/user action promotes them.

Record:
- candidate hash;
- source timing;
- comparison classification;
- rejection/protection reason;
- run ID.

29. INTEGRITY
SHA-256 is the baseline content-hash algorithm unless planning selects an equivalent or stronger interoperable standard for a specific reason.

Hash accepted output files.

Hash detection must catch same-size corruption.

30. BROWSER-LOCAL STATE
IndexedDB or equivalent may store:
- settings;
- directory handles;
- caches;
- convenience run data.

Loss of browser-local state must not destroy accepted archive identity or prevent archive verification.

31. SINGLE-WRITER RULE
Only one accepted-state mutation owns an archive at a time.

The browser must coordinate cross-tab writes.

External harnesses must respect contract-defined archive lock/transaction ownership.

Exact mechanism is selected in planning.

32. OFFICIAL EXPORT INGESTION
The archive architecture must support an ingestor for official OpenAI export data if that is the permitted/selected source mechanism.

Official-export ingestion produces the same accepted archive contract as any other authorized producer.

33. CONTRACT VERSIONING
The archive contract has a version.

Readers declare supported contract ranges.

Breaking schema/rule changes require migration.

Migration must be transactionally verified.

34. SELECTIVE NAVIGATOR / LLM ARCHIVER ADAPTATION
This architecture selectively adapts Navigator/LLM Archiver deterministic inventory/index, manifests, source-bound semantic-sidecar and AI-handoff principles into the product-specific SQLite Archive Index and harness contract. It does not copy Navigator's complete project schema, ontology, interpretive layers or unrelated graph systems.

Producer/audit/semantic provenance fields exist because the product's external-harness interoperability, source-binding and per-revision semantic-history requirements need them.

35. LOCAL TERMINOLOGY REGISTRY
Archive Contract: versioned machine-readable rules that define valid accepted archive structure and mutation.
Catalog: durable accepted corpus inventory.
Run Manifest: operation/checkpoint state.
Record Manifest: per-conversation accepted artifact description.
Producer-Neutral Authority: acceptance based on contract conformance and verification, not producer identity.
Transaction: bounded mutation that prevents incomplete replacement from becoming accepted.
Staged State: written but not yet accepted archive state.
Accepted State: committed current local archival truth.
Remote Visibility: whether an accepted object is currently observable through the selected remote inventory source.

36. ARCHITECTURE ACCEPTANCE
The architecture is acceptable when a future independent implementation can open only the archive plus its contract, correctly identify every accepted conversation, validate the corpus, add a recovered conversation through a compliant transaction, regenerate required derivatives, and leave the userscript able to continue without special-case foreign-data handling.


25. ECOSYSTEM-RESEARCH ARCHITECTURE ADDENDUM - 2026-10-03

25.1 Producer and ingestion expansion
The archive remains producer-neutral. The following producer classes are now explicitly recognized:

A. Official Export Ingestor
Accepts user-supplied official OpenAI export material such as conversations.json and maps it into the same canonical conversation/project/content schemas.

B. Permitted live browser producer
Exists only if the applicable agreement/service surface permits the exact acquisition mechanism. It uses the same archive transaction/verification contract and has no higher authority than other producers.

C. External/manual recovery producer
Accepts manually recovered or externally generated conversation/artifact content under explicit provenance and source-completeness classification.

D. Future migration producer
Transforms older accepted archive schemas into the current contract without changing semantic identity.

No producer gets authority merely from origin. Accepted authority comes from canonical identity, validation, integrity, provenance, transaction completion and independent verification.

25.2 Source completeness classification
Every ingestion transaction declares a source class before acceptance:
- STRUCTURED_COMPLETE: structured source is believed complete for the declared scope and passes completeness checks;
- STRUCTURED_PARTIAL: structured source exists but declared/observed coverage is incomplete;
- DOM_FALLBACK: content was derived primarily from rendered page state;
- MANUAL_RECOVERY: user/external content supplied through recovery flow;
- UNKNOWN: coverage cannot yet be established.

The exact enum names may be refined during planning, but the semantics are mandatory.

Rules:
- renderer success cannot upgrade source completeness;
- PARTIAL/UNKNOWN states remain visible through record manifest, catalog, UI, logs and verifier;
- an external/manual object may later become fully accepted when required source/coverage evidence and verification are satisfied;
- completeness transitions are append-only/auditable events.

25.3 Typed normalized content contract
The normalized message/content schema is extended from text-centric content into a typed block model.

Required block categories include:
text, code, execution output, file, image, audio, audio transcription, video/realtime media reference, citation/reference, grouped sources/search results, tool call/result, artifact/Canvas/Text Doc, Deep Research content, and provider-exposed reasoning/reasoning recap when present in accepted source.

Each block carries, as applicable:
- stable block/type identifier;
- parent message/object identity;
- source-local position/order;
- MIME/language/type metadata;
- attachment/artifact identity;
- source URL/reference metadata;
- hash/integrity metadata for locally accepted bytes;
- provenance/source class;
- conversion support status;
- renderer-visible fallback label.

The raw source remains authoritative. The normalized block model is deterministic and versioned.

25.4 Renderer boundary
Renderers are pure/controlled projections of accepted normalized state.

Renderer interfaces receive:
- canonical conversation identity;
- normalized ordered content;
- canonical metadata;
- attachment/artifact resolver;
- citation/reference resolver;
- renderer profile/options;
- deterministic path/name allocator inputs.

Renderers do not:
- perform remote acquisition;
- inspect live ChatGPT DOM for missing archival content;
- mutate canonical raw/normalized objects;
- decide source completeness;
- silently drop unknown content types.

25.5 Derived reader boundary
If the optional Offline Archive Reader is built:
- its code/assets live under versioned derived archive support paths;
- dependencies are locally bundled/pinned;
- indexes/search databases are explicitly derived;
- IndexedDB/browser cache is convenience only;
- reader state can be destroyed and rebuilt;
- reader cannot mutate accepted archive state except through an explicit future contract-governed operation;
- all deep links resolve through canonical object identity/path registry.

25.6 Packaging boundary
Canonical persistence is directory/object oriented and transactionally committed before optional packaging.
ZIP/package generation is post-acceptance derived work.
Large packaging uses streaming/bounded-memory mechanisms where practical and cannot be the only durable copy of an in-progress run.

25.7 Dependency provenance
Archive-critical dependencies require:
- pinned version;
- license record;
- source/project locator;
- integrity/hash in release materials where practical;
- no required runtime CDN for archive verification or offline reading;
- replacement/migration note when a dependency changes archive-visible behavior.

GPL/AGPL ecosystem implementations are concept evidence unless a later explicit license decision authorizes code reuse.

25.8 Official-export parity
Official export ingestion, manual recovery, and any permitted live producer converge before rendering at the canonical normalized model.
Output folder rules, record manifests, hashes, catalog semantics, verification and completion taxonomy do not fork by producer.

25.9 Incremental sync truth
Update timestamps, cursors or provider list ordering may optimize discovery.
They do not prove content equality.
Skip/unchanged decisions rely on canonical identity plus deterministic fingerprint/hash/metadata evidence defined in planning.

Incremental Sync is incremental in discovery and processing scope, not in archival representation: only changed conversations are reprocessed, but every accepted changed conversation revision is stored as a complete Raw Conversation JSON snapshot rather than a byte-delta or differential chain.

25.10 Auxiliary-content privacy boundary
Only provider-exposed content present in accepted source may be archived under reasoning/tool/artifact block types.
Hidden/private model chain-of-thought not present in the accepted source is outside the product's extraction objective.

26. SECOND-PASS ARCHITECTURE DELTAS - 2026-10-03

26.1 Unknown/future provider data
The archive contract is forward-safe:
- raw accepted provider evidence is preserved when semantic normalization does not yet understand a field/type;
- unknown normalized categories use explicit unknown/other representations with raw linkage;
- unknown workspace/content/asset labels are not guessed into known semantics;
- unsupported response envelopes fail conservatively rather than being recursively interpreted as valid known data.

26.2 Content-addressed accepted assets
Binary attachment/artifact storage may use SHA-256 content identity as the physical storage key.
Logical references remain separate records containing:
- provider/source identity;
- original filename/display name;
- project/conversation/message relationship;
- MIME/media metadata;
- byte size;
- accepted hash;
- provenance;
- source completeness and retrieval status.

Identical bytes may deduplicate physically while remaining distinct logical references.
Signed query credentials or temporary access tokens never become part of canonical physical identity.

26.3 Split-volume derived packaging
Very large optional packages may be emitted as multiple bounded parts.
The canonical directory/object archive is committed independently before packaging.
A volume-set index records:
- set identity;
- archive/contract version;
- part number/order;
- filename;
- bytes;
- hash/integrity;
- complete/partial/stopped status.

Merge/reassembly is a derived local operation and must detect missing, duplicate-conflicting or oversized/unsupported sets before producing a merged artifact.

27. CANONICAL ARCHIVE INDEX, HARNESS, AND SEMANTIC-ENRICHMENT ARCHITECTURE

27.1 Governing split
The product has two cooperating planes inside one archive:
- Deterministic archival plane: acquisition evidence, object identity, file locations, hashes, revisions, increments, completeness, assets, runs, failures, verification, and work cues.
- Semantic enrichment plane: source-bound R0-R4 projections generated by an authorized external harness/LLM for specific accepted conversation revisions.

Both planes are indexed in one SQLite Archive Index database. Raw/Normalized JSON, Markdown, DOCX, attachments, Project Sources, and other substantive archive files remain ordinary filesystem objects outside SQLite.

27.2 SQLite as Archive Index authority
The canonical index database format is SQLite because it is portable, transactional, queryable without a server, broadly supported by harness languages, and capable of enforcing relationships/constraints while traveling with the archive.

IndexedDB, OPFS, browser local storage, and other browser-private stores may be implementation caches/adapters. They are never the durable Archive Index authority.

The SQLite database is an inventory, lifecycle, relationship, navigation, and semantic-projection authority. It is not the only surviving copy of conversation content. If the deterministic portion is lost, it must be reconstructable from accepted archive files/manifests. Semantic derivations are expensive derived knowledge and must be preserved/versioned with their provenance.

27.3 Core logical tables
Exact SQL names may be frozen during Plan, but the following logical tables are required:
- archive_metadata: archive/schema/product identity and versioning.
- projects: Project identity, name, root path, status, Project Attachments/Sources relationships.
- conversations: stable conversation identity, Project/general parent, exact source title, sanitized filesystem title, current accepted revision, current archive path, aggregate counts/state.
- conversation_revisions: one deterministic row per accepted revision/increment, including revision/increment number, raw/normalized hashes, update/create timestamps, structural counts, completeness, comparison classification, acceptance reason, run ID, and prior-revision linkage.
- conversation_semantics: one row per conversation revision/fingerprint with nullable R0-R4, semantic origin/producer, source revision/fingerprint, derivation status, generated/verified timestamps, and validation evidence.
- assets: logical attachment/artifact/source records and accepted physical/hash identity where applicable.
- project_sources: Project Source identity, location, source state, and verification.
- runs: durable execution reports.
- run_objects: per-object outcome within each run.
- problems: persistent HTTP 500, acquisition, filesystem, conversion, collision, and other unresolved/recovered issues.
- collisions: true path-collision events, user/timeout decision, generated Version N path, and resolution state.
- verification_results: independent archive/output verification evidence.
- change_ledger: append-only archive/index lifecycle events.
- semantic_sources: source-methodology/provenance bindings for semantic derivations.
- schema_migrations: SQLite/archive contract migrations.

27.4 Hierarchy representation
SQLite rows do not possess meaningful physical order. The archive therefore represents folder organization through stable parent relationships, object type, Project/conversation identity, relative paths, and a deterministic hierarchy_order_key.

Canonical tree views/projections sort with the same mental model as the filesystem:
Archive
-> General
-> conversation
-> current conversation files
-> Attachments
-> Revisions
and
Archive
-> Projects
-> Project
-> Project Attachments
-> Project Sources
-> Conversations
-> conversation
-> current conversation files
-> Attachments
-> Revisions.
Historical conversation revisions are children of the owning conversation, never detached into a global revision tree.

The SQLite tree view and exported TSV/JSONL/Markdown projections must produce this deterministic hierarchy order so a human or harness sees the database in the same conceptual order as the archive folders.

27.5 Per-increment semantic slots
Every accepted conversation revision deterministically creates or exposes a semantic-work row bound to that revision and semantic source fingerprint.

The row initially contains deterministic identity/provenance fields and empty R0-R4 when no harness has attended it.

Example:
accepted_revision = 4
latest_semantic_revision = 1
semantic_lag_increments = 3.

The R0-R4 derived for revision 1 remain valid historical semantic projections of revision 1. They are not relabeled false merely because later increments exist. The current conversation is semantically lagging/incomplete until the newest accepted revision is derived.

Every accepted increment requires a new revision-bound R0-R4 derivation. The deterministic system creates the work cue. It never writes semantic summaries itself.

27.6 Semantic work state
Final enum spelling is Plan-level, but the semantics must distinguish:
- MISSING/PENDING: no accepted semantic derivation for that revision.
- CURRENT: R0-R4 exists and is bound to the current accepted revision/fingerprint.
- LAGGING: earlier revisions have semantic derivations but the current revision does not.
- FAILED/BLOCKED: a derivation attempt or source access failed.
- SUPERSEDED/HISTORICAL: retained derivation belongs to an older revision.

A harness work-queue view exposes exactly which revision rows need R0-R4.

27.7 Harness authority and write boundary
The Backup Manager and external harness are equal contract-conforming participants. Equal authority does not mean unrestricted writes.

Backup Manager ownership:
- provider/archive identity;
- folder/file locations;
- hashes;
- timestamps;
- revision/increment counters;
- structural counts;
- source/completeness/verification state;
- assets;
- runs;
- failures/collisions;
- semantic work cues and source fingerprints.

Harness ownership:
- R0-R4;
- semantic producer/origin;
- semantic derivation provenance;
- semantic notes/verification fields explicitly allocated by schema.

A harness write is accepted only when it targets an existing conversation revision, source fingerprint and schema version, preserves deterministic fields, includes required provenance, and passes deterministic validation.

27.8 Self-describing Archive System bootstrap
Archive initialization creates a portable Archive System/ documentation/control subtree.

Required conceptual contents:
Archive System/
  00 START HERE - Archive and Harness Guide.md
  01 Archive Contract.md
  02 Archive Index and SQLite Contract.md
  03 R0-R4 Semantic Indexing Guide.md
  04 Semantic Derivation and Source-Binding Procedure.md
  05 Harness Read-Write Protocol.md
  06 Incremental Safety and Revision Contract.md
  07 Verification Recovery and Collision Handling.md
  Machine Schemas/
  Database Schema/
  Source Methodologies/
  Source Register.

Exact filenames may be refined in Plan, but the information is mandatory.

A fresh harness pointed only at archive root must be able to discover:
- what the archive is;
- authoritative surfaces;
- raw/normalized/human-readable roles;
- folder layout;
- SQLite schema;
- deterministic versus semantic ownership;
- R0-R4 definitions;
- how to derive each level;
- source binding/fingerprints;
- semantic work queue;
- how to write enrichment safely;
- incremental comparison/promotion rules;
- verification/recovery/collision behavior;
- source/provenance locations.

27.9 Bundled governing methodology
The product-local Archive System documentation includes versioned, source-registered snapshots or faithful product-local adaptations of:
- Canonical Semantic Document Authoring - Work Philosophy & Standard, Knowledge Base Drive ID 1VlPvhtKTPxeZ5bX2DChHG3deLk9ReNZwoQBKAmDwoR8.
- Master File Table for AI-Readable Knowledge Bases - How Physical Inventory and Semantic Resolution Make Large Knowledge Bases Searchable, Current, and Governable, Knowledge Base Drive ID 1gwDUfmFMxSL4FUfxBeDP36MMQk36F-cc2i9m5e4PfzY.
- Master File Table Operating Contract, Knowledge Base Drive ID 11VUFvXOreYXaHUyTSneIIpvPP3X9fYg0NfWM5EuLlfE.

The Source Register records original title, stable source identity/Knowledge ID when available, revision/fingerprint, original locator, bundled/local path, license/authority where applicable, and product-version relationship.

27.10 Deterministic incremental safety
Incremental replacement never uses an LLM.

The accepted local revision is an information lower bound. A newly acquired candidate enters staging and is not written over accepted state.

Before promotion, deterministic comparison verifies as applicable:
- requested/returned conversation identity;
- Project membership;
- source/update timestamp constraints;
- pagination/source-completeness termination evidence;
- preservation of every previously accepted mapping node;
- preservation of accepted node semantics/relationships;
- preservation of non-volatile top-level data;
- accepted normalized-message fallback when raw source is unavailable;
- mapping/message/attachment/artifact structural counts;
- required active current-node chain validity;
- required assets/references or explicit partial-asset state;
- successful normalization and required output generation;
- independent verification.

Candidate classifications include identical, strict continuation, safe enrichment, valid repair, stale/truncated, wrong identity, divergent, or uncertain equivalents.
Classification boundaries are deterministic:
- identical: canonical identity matches and all accepted nonvolatile content, structural counts, relationships, assets/references, source fingerprint evidence, and supported completeness evidence are materially unchanged;
- strict continuation: canonical identity matches, every previously accepted nonvolatile item remains present and unchanged, and the candidate only appends later source content or relationships without regressing completeness;
- safe enrichment: canonical identity matches and previously accepted semantic content remains unchanged while the candidate fills previously missing metadata, references, assets, source fields, or other additive information that the contract permits to be enriched;
- valid repair: canonical identity matches and the candidate corrects a demonstrable prior defect in deterministic structure, metadata, normalization, pathing, or recoverable source representation while preserving accepted user-visible semantic content; repair evidence and independent verification are required;
- stale/truncated: the candidate is older, pagination/termination-incomplete, or loses previously accepted content, relationships, counts, branches, assets, or other required evidence;
- wrong identity: canonical conversation/project/source identity does not match the accepted object;
- divergent: identity matches but previously accepted nonvolatile content is changed, reordered, replaced, or removed without contract-defined repair evidence;
- uncertain: available deterministic evidence is insufficient to prove one of the safe classes.
Only identical, strict continuation, safe enrichment, and valid repair are safe classes. Identical does not create an accepted content revision. Strict continuation and safe enrichment create accepted changed revisions when all other gates pass. Valid repair advances only with explicit repair evidence and repair accounting. Stale/truncated, wrong identity, divergent, and uncertain candidates cannot replace accepted state and are rejected/preserved according to policy.

Only contract-defined safe classes can advance accepted state. Unsafe candidates are rejected and preserved as evidence where policy requires; accepted data remains untouched.

27.11 Transactional promotion
The high-level transaction is:
inventory observation
-> candidate acquisition into staging
-> source validation
-> accepted-versus-candidate comparison
-> normalization
-> human-readable rendering
-> attachment/source resolution
-> hashing
-> independent verification
-> SQLite candidate transaction
-> atomic/fixpoint promotion
-> completion evidence.

A crash before promotion leaves accepted state authoritative. Candidate residue is recoverable/garbage-collectable and never implicitly accepted.

27.12 Revision and increment accounting
Each accepted content revision/increment records:
- previous/current revision number;
- previous/current hashes;
- accepted_at/observed timestamps;
- remote source update/create timestamps where present;
- message/mapping/asset counts;
- comparison classification;
- acceptance reason;
- producing run ID;
- repair state;
- rejected-candidate counters;
- source/content/asset completeness.

sync_check_count increments for observations/checks.
increment_count increases only when a new accepted conversation revision is promoted.
repair_count and rejected_candidate_count are independent.

27.13 Accepted Raw revision retention
The archive retains the latest three accepted complete Raw Conversation JSON revisions per conversation, including the current accepted revision and up to two immediately prior accepted revisions. Historical rendered derivatives are not retained by default because they are deterministic products of the preserved Raw JSON. When a fourth retained candidate would be created, the oldest retained Raw revision becomes eligible for pruning only after the newest revision, all required current derivatives, SQLite/index state, verification evidence, and semantic-work cue have committed successfully. Interruption before that closure may leave extra history but must never leave too little. The revision/increment ledger remains durable even after an old Raw revision ages out.

27.14 Portable projections
SQLite is the editable index authority. The system may deterministically generate read-only convenience projections such as:
- Conversation Master Index.tsv
- Conversation Master Index.jsonl
- Conversation Master Index.md
- Project Index
- Semantic Work Queue.

These projections never become a second editable authority.

27.15 Canonical conversation filesystem layout
General/<Conversation Title>/
  Conversation.md
  Conversation.docx
  Conversation - Full Fidelity.md
  Raw Conversation.json
  Normalized Conversation.json
  Attachments/
    <original filename>
  Revisions/
    Revision <NNNN>/
      Raw Conversation.json
      revision-manifest.json
    Rejected Candidates/
Projects/<Project Name>/
  Project Attachments/
    <original filename>
  Project Sources/
  Conversations/<Conversation Title>/
    Conversation.md
    Conversation.docx
    Conversation - Full Fidelity.md
    Raw Conversation.json
    Normalized Conversation.json
    Attachments/
      <original filename>
    Revisions/
      Revision <NNNN>/
        Raw Conversation.json
        revision-manifest.json
      Rejected Candidates/
The current accepted Raw Conversation.json remains at the conversation-folder root. Revisions/ stores only retained prior accepted Raw revisions after they stop being current, so the archive does not duplicate the live copy. A folder such as Revision 0004 represents accepted conversation revision 4 after a newer revision becomes current. Historical rendered derivatives are not stored there by default because they are reproducible from the retained Raw JSON. Rejected Candidates/ preserves suspicious non-accepted candidate evidence separately and does not count toward the three accepted-revision retention window.
Conversation and Project titles preserve source naming except filesystem-forbidden characters are replaced with spaces, repeated whitespace is collapsed, and leading/trailing whitespace is trimmed. Exact original names remain metadata. Reserved/empty filesystem names receive the minimum deterministic safe fallback.
27.16 True collision behavior
The same canonical object at its established path is an update, not a collision.

A true collision with another object:
1. opens a user decision prompt;
2. waits ten seconds;
3. if unanswered, allocates the next non-overwriting Version N name;
4. persists the event and decision;
5. surfaces all automated collision resolutions in the final execution report.

27.17 ZIP/package boundary
ZIP is not part of normal canonical persistence and is off by default. Portable package generation is explicit/optional. Large package generation may use bounded-memory split volumes and a verified part index.

27.18 Offline Reader boundary
The Offline Reader is a derived read-only presentation/index layer. It can search, browse, navigate, display rich content, inspect branches/attachments, and print/export. It cannot silently mutate canonical archive/index authority. It is archive-level (one per archive), generated by default after runs that change the archive, opens from local disk without a server, and loads conversation content on demand (spec 05 section 43.10).

27.16 Accepted-raw change invalidates and regenerates current derivatives
Whenever a newly accepted Raw Conversation JSON revision becomes current, every current derivative that depends on that raw revision is regenerated from scratch from the newly accepted source rather than patched in place. At minimum this includes:
- Normalized Conversation.json;
- Conversation.md;
- Conversation.docx;
- Conversation - Full Fidelity.md;
(A retired Conversation - Full Fidelity.docx is deleted at the same time.)
- deterministic hashes/manifests and index fields derived from those artifacts.
The new current derivatives replace the previous current derivative files only after generation and required verification succeed. Historical derivative copies are not retained by default because the retained historical Raw revisions remain sufficient to deterministically recreate them.

The same promotion transaction updates the SQLite Archive Index with the new accepted revision/increment, hashes, counts, timestamps, output state, verification state, and semantic work cue. The corresponding R0-R4 semantic slot for the new accepted revision begins empty/pending until an authorized harness derives it. Earlier semantic rows remain attached to the exact revisions they describe.

27.17 Attachment identity and revision policy
Conversation and Project attachments are treated as immutable downloaded source objects identified primarily by their provider attachment/file identity, not by filename. A repeated filename does not imply identity or sameness; distinct provider IDs are distinct logical attachments even when names match.

Attachments therefore do not have an accepted-revision chain analogous to conversations. For each stable attachment identity the archive tracks whether the object is discovered, downloaded/present, missing/unavailable, failed, or verified, together with its original metadata, archive path, hash, source relationship, and retrieval history as applicable. Once accepted bytes for a stable attachment identity are verified, ordinary conversation increments reference that attachment rather than creating attachment revision snapshots.

If the same provider attachment identity later yields materially different bytes/hash unexpectedly, treat that as an integrity/source anomaly requiring explicit investigation rather than silently creating an attachment revision or overwriting the accepted bytes.


