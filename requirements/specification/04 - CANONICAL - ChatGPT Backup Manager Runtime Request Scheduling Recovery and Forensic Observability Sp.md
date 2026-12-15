# 04 - CANONICAL - ChatGPT Backup Manager Runtime Request Scheduling Recovery and Forensic Observability Specification

Source: https://docs.google.com/document/d/1DjqbMPOORn7iurAR8Vu0r_NiL6YytB08DktQ3048Ztg
Drive ID: 1DjqbMPOORn7iurAR8Vu0r_NiL6YytB08DktQ3048Ztg
Snapshot: 2026-10-12; native revision recorded in SOURCES.json.
Amended: 2026-11-28 (Output Set v2 - five outputs; spec 05 section 43 and registry section 22 are authoritative).

R0 - SEMANTIC IDENTITY TITLE
CHATGPT BACKUP MANAGER RUNTIME, REQUEST SCHEDULING, RECOVERY, AND FORENSIC OBSERVABILITY SPECIFICATION
SPECIFICATION DOMAINS: Runtime Architecture and Subsystems; Reliability, Security, Logging, and Failure Model
Detailed State, Long-Patience Acquisition, Retry, HTTP 500 Recovery, Pipeline Execution, and AI-Usable Troubleshooting Evidence

COMPACT METADATA
Artifact Type: Technical Runtime / Reliability / Observability Engineering Specification
Canonical Status: Working Canonical Baseline
Scope: Runtime execution, scheduler, state transitions, retries, recovery, issue handling, forensic logs, and run outcomes
Parent Index: ChatGPT Backup Manager Greenfield Canonical Specification Set
Source Lineage: Explicit user requirements; legacy v2.3.14 successful scheduler/pipeline concepts as behavioral evidence; Third MASTER run-truth and logging defect findings
Critical Empirical Observation: Some persistent web-side HTTP 500 conversations have reportedly become retrievable after successful interaction through the official ChatGPT mobile application; mechanism unknown and no mobile-spoofing implementation is authorized.

R1 - COMPRESSED CANONICAL INDEX
Run truth: one canonical state model and shared final outcome evaluator.
Request scheduler: central owner of all permitted remote requests, concurrency, jitter, backoff, Retry-After, cooldown, cancellation, and long-patience timeouts.
Network restraint: conservative acquisition, no bypass path, no hidden parallel request loop.
Parallel local work: processing may continue while acquisition waits.
Long-patience timeout: separate start/header, body-idle, and total-lifetime deadlines.
5xx lifecycle: immediate bounded retry -> deferred retry -> late-run retry -> durable unresolved issue.
HTTP 500 registry: persistent title, conversation ID, Project context, attempts, dates/times, run history, latest error, and resolution state.
Manual resume: resumable state can be discovered automatically; requests continue only after explicit user action.
Pipeline: acquisition lane -> bounded buffer -> processing lane -> archive transaction -> verification.
Forensic event plane: detailed structured events suitable for another AI to diagnose failures.
Human summary: important-points-only section at the beginning/front of the same forensic log system.
Logger truth: redaction, loss accounting, occurrence/persistence times, sequence/hash/index reconciliation, health state.
Run completion: selected objects, Sources, attachments, filesystem, logger, catalog/manifest, and verifier must reconcile.

R2 - CANONICAL SINGLE-SENTENCE ESSENCE
Runtime execution is governed by one observable state machine and one conservative central scheduler that waits patiently, spaces and jitters requests, defers recoverable failures without blocking local processing, preserves persistent HTTP 500 problem identity, never auto-resumes network work, and emits a truthful AI-usable forensic record whose final outcome agrees with the physical archive and independent verifier.

R3 - CANONICAL PARAGRAPH
The runtime is designed so that waiting, retrying, processing, writing, and failing are all explicit states rather than hidden control flow. Every permitted service-facing request passes through a single scheduler that limits concurrency, applies randomized spacing, respects Retry-After and cooldowns, uses deliberately long phase-aware timeouts, and defers recoverable 5xx failures so unrelated conversations can continue. Conversation acquisition remains conservative, while already acquired content can be normalized, rendered, hashed, and written locally in parallel within bounded memory. Persistent HTTP 500 failures are retained across runs with title and conversation ID so the user can retry later or manually recover the content through an external harness. Resumable state may be detected automatically, but remote execution resumes only after a human command. All major state transitions, requests, errors, retries, filesystem mutations, transactions, user controls, integrity checks, and verification outcomes are captured in a structured forensic log with a concise human summary at its beginning and enough correlated evidence for another AI to troubleshoot the run.

R4 - ONE-PAGE MENTAL MODEL
Runtime flow:
User action
-> Run State initialized
-> Scheduler queues permitted acquisition
-> randomized wait
-> request attempt
-> success OR 429 cooldown OR retryable 5xx defer OR terminal classification
-> validated raw item enters bounded buffer
-> local processing continues
-> transaction stages outputs
-> hashes and indexes update
-> independent verification
-> shared outcome evaluator
-> forensic logger final reconciliation
-> truthful review state.

Failure handling:
500 does not mean permanently lost.
First 5xx -> retry by policy.
Persistent 5xx -> defer.
Fresh work continues.
Late-run retry round runs.
Still failing -> durable server-error issue.
Later manual Retry or external recovery may resolve it.

Resume:
restore state automatically -> show Resume -> wait for human -> then resume.

Logging:
Human Summary at top/front
+
structured events with correlation IDs
+
session index/hash continuity
+
explicit logger health and loss accounting.

R5 - CANONICAL DEEP INDEX
1. Runtime ownership and single-operation gate
2. Run lifecycle and object states
3. Shared run outcome evaluator
4. Central request scheduler
5. Request classes and concurrency
6. Randomized pacing and adaptive pressure
7. Long-patience timeout model
8. HTTP 429 and Retry-After
9. HTTP 5xx lifecycle
10. Persistent HTTP 500 registry
11. Mobile-app recovery observation boundary
12. Acquisition lane
13. Bounded buffer
14. Processing lane and local parallelism
15. Project Source phase
16. Attachment acquisition
17. Pause
18. Skip
19. Cancel
20. Recovery
21. Manual Resume
22. Immutable run attempts
23. Forensic event schema
24. Human-readable forensic summary
25. Log segmentation/index/hash continuity
26. Log redaction and privacy
27. Logger health and loss accounting
28. AI troubleshooting bundle
29. Global error attribution
30. Runtime metrics
31. Completion reconciliation
32. Local terminology registry
33. Runtime acceptance invariants

R6 - FULL CANONICAL ARTIFACT

1. RUNTIME OWNERSHIP
One runtime coordinator owns the active operation.

No two components independently decide that a run is complete.

The coordinator owns:
- run ID;
- run attempt ID;
- mode;
- settings snapshot;
- selected object set;
- state partitions;
- scheduler reference;
- transaction manager reference;
- logger reference;
- verifier reference.

2. SINGLE-OPERATION GATE
Only one accepted-state-mutating operation may own a selected archive at a time.

Mutating examples:
- Full Export;
- Incremental Sync;
- Current Thread commit;
- external-import reconciliation;
- repair.

Read-only verification may run concurrently only against a stable accepted snapshot.

3. RUN LIFECYCLE
Conceptual run states:
IDLE
PREPARING
SCANNING
READY
RUNNING
PAUSED
CANCELLING
CANCELLED
VERIFYING
COMPLETE
PARTIAL
FAILED

Final names can change in planning, but transitions must be explicit and testable.

4. CONVERSATION OBJECT STATES
Conceptual object states:
pending
acquisition_wait
acquiring
retry_wait
acquired
queued_for_processing
processing
staged
committing
complete
failed
unavailable
skipped_by_user
cancelled_before_start
interrupted
blocked
protected_candidate

Transient states cannot remain hidden at finalization.

5. TERMINAL PARTITION INVARIANT
Every selected conversation belongs to exactly one final permitted category before outcome evaluation.

The same principle applies independently to:
- attachments;
- Project Sources;
- required generated outputs;
- verification requirements.

6. SHARED RUN OUTCOME EVALUATOR
Final result is calculated from canonical state.

It evaluates:
- selected conversation terminal partition;
- attachments;
- Project Sources;
- raw output requirements;
- enabled generated outputs;
- filesystem health;
- catalog/manifest persistence;
- integrity state;
- verifier state;
- logger health;
- cancellation.

Individual workflows do not implement their own looser "success" definition.

7. CENTRAL REQUEST SCHEDULER
All permitted service-facing requests use the scheduler.

The scheduler owns:
- queue;
- request class;
- concurrency;
- earliest allowed start;
- jitter;
- pressure level;
- retry timing;
- Retry-After;
- global cooldown;
- cancellation;
- timeout phases;
- telemetry.

No acquisition module may call a remote detail/file endpoint outside the scheduler.

8. REQUEST CLASSES
Candidate classes:
conversation-list
project-list
project-conversation-list
conversation-detail
project-source-metadata
project-source-body
attachment-metadata
attachment-body
session-capability if required

Separate classes allow safe policy differences without hidden request bypass.

9. CONSERVATIVE CONVERSATION ACQUISITION
Default conversation-detail acquisition remains single-flight or similarly conservative until qualification proves a higher concurrency is appropriate and allowed.

The legacy product's conservative acquisition behavior is retained as a successful method, but its code is not reused.

10. RANDOMIZED REQUEST SPACING
The scheduler must support a configured minimum and maximum inter-request spacing.

For each eligible request start, choose a delay inside the effective range.

Properties:
- not a rigid repeated five-second cadence;
- current chosen delay visible in UI;
- logged;
- production randomness suitable for load distribution;
- test randomness seedable;
- bounds validated;
- not used for restriction evasion.

11. ADAPTIVE PRESSURE
Repeated pressure events can widen spacing or reduce concurrency.

Possible pressure states:
baseline
cautious
restricted
cooldown

Healthy responses can gradually reduce pressure.

Exact thresholds and multipliers remain plan-level configuration backed by tests.

12. LONG-PATIENCE TIMEOUT MODEL
A single short total timeout is rejected.

Use separate concepts:
Start/Connection Deadline
Header Wait Deadline
Body Idle Deadline
Overall Request Lifetime

Body activity can reset idle time where appropriate.

The overall lifetime remains finite.

Cancellation interrupts any wait.

13. TIMEOUT SETTINGS
Timeout values are visible to the user in advanced settings.

They persist.

The UI explains which timeout fired.

The forensic event records the timeout phase.

Exact default values remain open until implementation planning and synthetic/empirical testing.

14. WHY LONG PATIENCE EXISTS
The user has observed conversations that:
- repeatedly return server error on web;
- can still be visible in the ChatGPT UI;
- may later become retrievable after successful interaction through the official ChatGPT mobile application;
- remain retrievable on web afterward.

The causal mechanism is unknown.

The specification treats such conversations as potentially recoverable.

15. SAFE RESPONSE TO THE MOBILE OBSERVATION
Allowed product responses:
- patient timeout;
- ordinary retry through the same authorized path;
- deferred retry;
- later retry round;
- persistent issue record;
- user-initiated Retry in a later run.

Not authorized:
- spoofing the mobile application;
- changing user-agent to imitate mobile for bypass;
- private mobile protocol replication;
- automated message sending to mutate conversations;
- bypassing service restrictions.

16. RETRYABLE 5XX LIFECYCLE
Stage 1: immediate bounded retry
Use ordinary scheduler/backoff.

Stage 2: deferred retry
Release acquisition lane to unrelated work.

Stage 3: late-run retry
After fresh work substantially drains, retry eligible unresolved items.

Stage 4: persistent unresolved issue
Record durable server-error problem and allow the run to finish truthfully as partial/failed according to outcome policy.

No infinite automatic loop.

17. HTTP 429
On 429:
- parse structured HTTP status, not arbitrary numeric text;
- honor Retry-After when available;
- enter global acquisition cooldown where required;
- show countdown;
- log event;
- allow safe local processing of already acquired items;
- do not rotate endpoints or identities to bypass the limit.

18. RETRY TIMING
Retry delay may use:
- exponential/backoff component;
- jitter;
- Retry-After floor;
- current pressure level.

Every scheduled retry has:
- due time;
- reason;
- attempt count;
- object ID;
- visible countdown when current/important.

19. HTTP 500 REGISTRY
Persistent machine record concept:
_issues/server-error-conversations.json

Human problem report may project the same data.

Each issue contains:
- issue ID;
- conversation ID;
- last known title;
- General/Project classification;
- Project ID;
- Project name;
- first seen;
- last seen;
- first failing run;
- latest failing run;
- status history;
- attempt history;
- last error;
- current state;
- accepted archive path if one exists;
- resolution method;
- resolution time;
- manual note where explicitly entered.

20. SERVER-ERROR ISSUE STATES
Suggested:
unresolved
retry_scheduled
manual_attention_recommended
externally_recovered
recovered_by_script
remote_unavailable
ignored_by_user
resolved

Resolved issues remain historical.

21. ACQUISITION LANE
Acquisition operates on selected conversation descriptors.

For each:
- wait for scheduler eligibility;
- perform request;
- classify outcome;
- validate response identity/structure;
- estimate buffer bytes;
- enqueue raw item or schedule retry;
- persist checkpoint.

22. BOUNDED BUFFER
Bound by:
- item count;
- byte count.

A single valid conversation larger than ordinary byte limit may use a controlled one-item exception.

The exception is explicit and logged.

23. PROCESSING LANE
Local processing can continue while network waits.

Phases may include:
validate
normalize
Markdown
DOCX
hash
attachment integration
record manifest
transaction commit

Parallel worker count is configurable within safe memory/ordering constraints.

24. PARALLELISM PRINCIPLE
Use network restraint and local parallelism.

Do not translate "parallel processing" into large parallel remote request bursts.

25. ATTACHMENTS
Attachment requests use scheduler.

Streaming/download behavior uses long idle timeout appropriate for file transfer.

Expected metadata and hash verification are recorded.

26. PROJECT SOURCES
Project Sources run under scheduler.

Default preference is conversation-first:
selected conversations and their attachments first, selected Project Sources afterward.

This prevents a Project with many files from blocking the first conversation commits. Each successfully completed conversation commits independently; failure, cancellation, retry exhaustion, or corruption affecting a later object cannot roll back an already accepted conversation, and run-level partial/failure state is recorded separately from per-conversation accepted commit state.

27. PAUSE
Pause stops new acquisition starts.

The UI clearly states whether local processing continues.

Pause does not discard queued state.

28. SKIP
Skip has an explicit target.

Once finalized as user skip for the run, late in-flight completion cannot silently reverse it.

29. CANCEL
Cancel is confirmed.

It:
- stops new scheduling;
- aborts active work where safe;
- reaches transaction-safe boundaries;
- persists recoverable state;
- leaves committed files;
- marks run cancelled;
- never reports complete.

30. RECOVERY
Startup/archive-open may discover:
- incomplete run;
- incomplete transaction;
- unresolved retry state;
- prior destination handle;
- persistent settings.

It reconstructs local context.

It does not start remote acquisition.

31. MANUAL RESUME
Resume requires a human action.

Resume:
- loads prior state;
- creates a new run-attempt record;
- preserves completed accepted work;
- refreshes required inventory where permitted;
- schedules unfinished eligible work;
- keeps prior failures in history.

32. RUN ATTEMPT HISTORY
Run attempts are logically append-only.

Each includes:
- attempt ID;
- start/end;
- initiating action;
- prior state;
- settings snapshot identifier;
- outcome;
- fatal errors;
- cancellation;
- continuation relation.

A later Resume must not overwrite the timestamp/error evidence of an earlier failed attempt.

33. FORENSIC LOGGING PURPOSE
The forensic log is both:
- a human operational record;
- an AI troubleshooting record.

Another AI should be able to diagnose an injected/runtime failure using the canonical docs plus the relevant log and verifier report.

34. HUMAN SUMMARY AT THE BEGINNING
The forensic log presentation starts with an important-points-only human summary.

Summary fields:
operation
result
start/end/duration
selected conversations
completed
failed
skipped
unavailable
attachments
Project Sources
unresolved HTTP 500 count
retry count
cooldown count/duration
archive-wide errors
path-shortening/collision events
external modifications
verification result
logger health
important next actions

This summary is part of the logging subsystem, not a separate unrelated log product.

35. STRUCTURED EVENT PLANE
Detailed events follow the summary or are linked through an index if segmentation is required.

Representative event fields:
schema_version
capture_ordinal
event_id
seq
occurred_at
persisted_at
elapsed_ms
session_id
run_id
run_attempt_id
correlation_id
category
event
level
lane
phase
object_type
object_id
conversation_id
conversation_title
project_id
project_name
request_class
attempt
max_attempts
http_status
retryable
wait_ms
next_retry_at
filesystem_operation
relative_path
transaction_id
state_from
state_to
context
data
redaction_flags
prev_hash
record_hash

Fields are optional where not semantically applicable.

36. EVENT CATEGORIES
application
ui
settings
scan
selection
scheduler
api
acquisition
processing
filesystem
path
transaction
catalog
manifest
issues
integrity
verification
recovery
control
security
logger
performance

37. OCCURRENCE VS PERSISTENCE TIME
occurred_at means when the event happened.
persisted_at means when the logger durably wrote it.

These timestamps must not be conflated.

38. CAPTURE ORDINAL
Capture ordinal records order at event capture before asynchronous persistence can reorder visible storage timing.

39. LOG REDACTION
Never log raw:
authorization headers
cookies
bearer tokens
passwords
OAuth secrets
signed asset credentials
X-Amz-Signature
X-Amz-Credential
X-Amz-Security-Token
other secret query tokens

Signed URL logging uses safe origin/class, useful nonsecret metadata, and optional stable redacted hash.

40. CONTENT PRIVACY
Routine logs should not duplicate entire conversation bodies.

Operational identity such as title and conversation ID is allowed because troubleshooting requires it.

A future diagnostic-content mode, if ever added, must be explicit and privacy-labeled.

41. LOG TRUNCATION ACCOUNTING
If the logger sanitizes or truncates large arrays/objects, it records:
input_count
persisted_count
omitted_count
digest/reference where useful

Silent omission is prohibited.

42. PRE-LOGGER BUFFER LOSS
If events occur before persistent logger readiness:
- bounded buffer;
- dropped count;
- explicit loss event if overflow occurs;
- logger health degrades if evidence completeness is affected.

43. LOG SEGMENTATION
Large sessions may segment.

Session index records:
- segment IDs;
- event counts;
- first/last seq;
- first/last hash;
- byte counts;
- categories/levels summary;
- logger health.

44. HASH CONTINUITY
A tamper-evident event hash chain or equivalent continuity method is required unless planning selects another equally verifiable design.

45. QUIESCENT FINALIZATION
Finalization cannot create new unindexed events after the final session index is frozen.

At closure:
sequence == durable event count == index event count, subject to explicitly recorded permitted summary/header records.

Final hash and segment index reconcile.

No queue debt remains.

46. LOGGER HEALTH
healthy
degraded
failed

Persistence/index failure updates logger health immediately.

UI displays it.

47. GLOBAL ERROR ATTRIBUTION
Do not assume every window/unhandled error belongs to the application.

Record:
- source/stack;
- application-owned code match;
- run correlation;
- attribution confidence;
- nearby action.

48. AI TROUBLESHOOTING BUNDLE
The UI should make it easy to give another AI:
- app version;
- archive contract version;
- settings snapshot;
- run summary;
- relevant issue records;
- correlated log events;
- error stack;
- verifier report;
- environment/capability summary.

No secrets.

49. PERFORMANCE TELEMETRY
Record aggregates:
scan duration
request durations
processing durations
buffer high-water
bytes written
retries
cooldown duration
DOCX generation time
verification time
log volume

50. COMPLETION RECONCILIATION
Final result reconciles:
run state
conversation states
attachments
Project Sources
filesystem
transaction state
catalog
manifest
issues
integrity
forensic logger
verifier

Any contradiction blocks a clean verified-complete result.

51. LOCAL TERMINOLOGY REGISTRY
Request Scheduler: sole remote request admission and timing authority.
Acquisition Lane: remote conversation/file acquisition execution.
Processing Lane: local transformation/integrity execution.
Deferred Retry: retry scheduled later so one failing object does not block fresh work.
Late-Run Retry: final bounded retry round after fresh work has largely drained.
Long-Patience Timeout: finite multi-phase timeout intentionally generous to slow/recoverable requests.
Forensic Event Plane: complete structured operational event history.
Logger Health: explicit trust state of forensic persistence.
Run Attempt: one execution attempt within a resumable run lineage.

52. RUNTIME ACCEPTANCE
Runtime passes when a synthetic adversarial run can be reconstructed from state and logs, persistent 500 conversations remain identifiable/retryable across reload, scheduler limits are never bypassed, manual Resume never starts without user action, local processing continues safely during network waits, and the final outcome matches the physical archive plus independent verifier.


34. ECOSYSTEM-RESEARCH RUNTIME ADDENDUM - 2026-10-03

34.1 Source classification is runtime state
The run state model now includes source/completeness state independent from output/write state.

An object can therefore be:
- successfully rendered but PARTIAL;
- successfully written but UNKNOWN completeness;
- manually recovered but awaiting canonical verification;
- structured-complete and verified.

Final outcome evaluation must combine both axes. Renderer/file success never upgrades acquisition completeness.

34.2 Official-export ingestion lane
Official local export ingestion is a local-processing workflow.
It does not use the remote Request Scheduler.
It still uses:
- operation gate;
- source classifier;
- normalization;
- path planner;
- archive transaction manager;
- integrity;
- logger;
- issue registry;
- independent verifier;
- final outcome evaluator.

This gives the product a complete local ingestion path even when live automated acquisition is compliance-blocked.

34.3 Manual recovery lane
Manual/external recovery uses the same local processing lane but records:
- recovery producer;
- recovery timestamp;
- source class;
- user/external provenance;
- missing/unknown source coverage;
- verification transitions.

34.4 Scheduled remote work remains prohibited
Ecosystem tools demonstrate demand for scheduled exports, but the baseline Backup Manager does not schedule unattended remote ChatGPT acquisition.
The accepted human-control rule remains:
- resumable state can be restored;
- local verification/processing can be resumed under existing local rules;
- remote acquisition begins/resumes only after explicit user command.

34.5 Local checkpoint research boundary
A future purely local Current Thread checkpoint feature may be evaluated separately if it performs no autonomous remote fetch and cannot overwrite accepted archive state.
It is not part of the baseline runtime yet.

34.6 Package generation
Optional ZIP/package generation is post-acceptance derived work.
Its progress/error state is distinct from canonical archive commit state.
A package failure cannot roll back or invalidate already accepted canonical directory/object state unless the package itself was the explicitly requested deliverable and is separately reported failed.

34.7 Dependency/network observability
If an archive-critical component attempts to load an unexpected remote/CDN dependency, the run treats that as a configuration/security defect rather than silently fetching it.
Offline reader and verifier paths must remain locally resolvable.

35. SECOND-PASS RUNTIME / FORENSIC DELTAS - 2026-10-03

35.1 Pagination progress and termination
Every remote pagination loop is an explicit state machine.
It records:
- chain/source identity;
- requested cursor/page token;
- returned cursor/page token;
- item/message counts;
- source page count/bytes;
- progress evidence;
- termination reason.

Failure conditions include:
- repeated cursor;
- cursor cycle;
- no new progress where progress is required;
- malformed page;
- identity conflict;
- configured page/byte bound reached before proven end;
- provider error before termination.

These conditions cannot be converted to clean completion. The affected scope becomes INCOMPLETE/PARTIAL with durable diagnostics.

35.2 Multi-axis completion
RunOutcomeEvaluator maintains distinct final dimensions for:
- source completeness;
- conversation/content completeness;
- asset completeness;
- required derived outputs;
- filesystem/transaction state;
- catalog/manifest integrity;
- independent verifier health;
- logger health.

The UI may summarize these, but must preserve the distinctions. For example, conversation content complete + historical asset unavailable is not equivalent to fully complete.

35.3 Sanitized compatibility/troubleshooting bundle
The forensic subsystem may derive a shareable troubleshooting bundle from detailed local logs.
Before emission it applies a dedicated privacy projection that removes high-risk identifiers and content.

Allowed examples:
- product/version/schema/contract versions;
- coarse browser and userscript-manager family/version;
- capability flags;
- sanitized operation/endpoint path shapes and query-key names;
- HTTP/error classes without private bodies;
- cursor-chain termination reason;
- verifier/logger health;
- safe aggregate counts.

Prohibited:
conversation/message bodies, titles, filenames, account/workspace/project/conversation IDs, email, auth tokens, cookies, signed URL secrets, raw private response bodies, full high-entropy user-agent values.

The detailed forensic log remains local authority; the compatibility bundle is a derived support artifact.

36. INCREMENTAL CANDIDATE, REVISION, AND SEMANTIC-WORK RUNTIME

36.1 Candidate staging
Incremental acquisition never writes a newly fetched conversation directly over the accepted archive.

Each candidate receives a staging transaction identity and progresses through:
acquired
-> source-valid
-> compared
-> normalized
-> rendered
-> independently verified
-> promotable
-> promoted
or
-> rejected/deferred.

Accepted archive state remains authoritative until the promotion transaction closes.

36.2 Deterministic comparison only
No LLM/semantic judgment participates in deciding whether a candidate can replace accepted archival state.

Comparison uses deterministic evidence such as:
- conversation identity;
- Project membership;
- advertised/detail update times;
- pagination termination proof;
- source-completeness state;
- mapping/node preservation;
- accepted message preservation;
- non-volatile top-level preservation;
- active current-node/root-chain validity;
- structural counts;
- asset/reference state;
- hashes/fingerprints;
- independent conversion/verification outcomes.

36.3 Accepted revision versus observation
Distinguish:
sync_check_count: every qualifying observation/check.
accepted_revision_number: current accepted content revision.
increment_count: number of accepted changed revisions after initial archive.
repair_count: accepted repair operations.
rejected_candidate_count: unsafe/non-promoted candidate count.

An unchanged check never increases increment_count.

36.4 Semantic work cue after promotion
When a new conversation revision is accepted, runtime/index logic creates or exposes a semantic-work slot for that exact revision/fingerprint.

The script does not derive R0-R4.
Until an authorized harness fills the slot, deterministic state records semantic work as pending/missing/lagging according to schema.

Runtime derives:
current_revision
latest_semantic_revision
semantic_lag_increments.

Example:
current_revision = 4
latest_semantic_revision = 1
semantic_lag_increments = 3.

Earlier R0-R4 remain preserved for their own revisions.

36.5 Semantic work completion
A harness submission is accepted only if:
- target conversation/revision exists;
- target fingerprint matches;
- schema version is supported;
- required provenance is present;
- deterministic fields are untouched;
- R0-R4 fields satisfy structural contract;
- database transaction succeeds;
- post-write readback verifies the accepted semantic row.

36.6 Persistent execution report
Every run writes durable report/index state that survives UI closure/restart.

Report includes as applicable:
- run ID/mode;
- selected scope;
- start/end;
- new/changed/unchanged/repair/rejected counts;
- accepted increments;
- HTTP 500/problem counts;
- retry/deferred state;
- collisions;
- user/timeout collision decisions;
- generated Version N paths;
- source/content/asset completeness;
- required output state;
- verifier health;
- logger health;
- forensic-log locator;
- SQLite transaction/index status.

Final UI results are rendered from this durable state.

36.7 Collision decision window
True path collisions expose a ten-second user decision window.

If unresolved:
- allocate next safe Version N path;
- never overwrite the unrelated existing object;
- persist timeout and generated path;
- continue when safe;
- surface the automatic decision in final results.

A path occupied by the same canonical archive identity is handled by the incremental transaction system, not collision flow.

36.8 Archive Index transaction
SQLite index updates participate in archive transaction closure.

A run/object is not fully complete merely because files exist. Required current rows, revision records, run/change events, verification state, and semantic-work cue must reconcile with filesystem/provider state.

36.9 Index projection generation
TSV/JSONL/Markdown index projections, if enabled, are generated after authoritative SQLite commit and are reproducible. Projection failure is reported separately from core archive/index commit according to required-output policy.

36.10 Harness-safe concurrency
The Plan must define cross-process/tab locking or transaction coordination so a browser exporter and external harness cannot corrupt the same SQLite/archive state.

At minimum:
- schema migrations are exclusive;
- deterministic-field mutations and semantic-field mutations respect ownership;
- source revision/fingerprint checks prevent stale semantic writes;
- write conflicts fail visibly;
- no last-writer-wins overwrite of conflicting accepted records.

36.11 Archive System bootstrap at initialization
On first archive initialization, runtime materializes required self-describing Archive System documentation, database/schema resources, machine schemas, source-methodology references/snapshots, and Source Register before claiming the archive fully initialized.

Existing archives missing required bootstrap artifacts enter repair/migration rather than silently continuing with an incomplete contract.

36.12 Current-derivative regeneration after accepted Raw promotion
Promotion of a new accepted Raw Conversation JSON revision invalidates all current deterministic derivatives for that conversation. Runtime regenerates Normalized Conversation.json, Conversation.md, Conversation.docx, Conversation - Full Fidelity.md, hashes/manifests, and dependent current index fields from the newly accepted Raw revision. Derivatives are rebuilt, not incrementally patched.

The prior current derivatives remain authoritative until the replacement derivative set has generated and passed required verification. Only then does the transaction publish the new derivative set as current. This rule prevents a newly accepted Raw revision from coexisting with stale current human-readable outputs.

36.13 Accepted Raw retention and safe pruning
Retain the latest three accepted complete Raw Conversation JSON revisions per conversation. The current accepted Raw Conversation.json remains at the conversation-folder root; up to two immediately prior accepted Raw revisions are preserved inside that same conversation folder under Revisions/Revision <NNNN>/ with revision-manifest.json. Revisions/ is a sibling of Attachments/. Revisions/Rejected Candidates/ preserves suspicious non-accepted candidates separately and does not count toward the accepted-revision retention window. A newly accepted fourth candidate may cause the oldest retained accepted Raw revision to be pruned only after the newest Raw revision, all required current derivatives, SQLite/index state, verification evidence, and semantic-work cue have committed successfully. Crash/interruption may leave extra retained revision folders; it must never prune early and reduce protection.

36.14 Attachment runtime state has no revision chain
Attachments are immutable source downloads keyed by provider attachment/file identity. Runtime tracks discovery, download/presence, missing/unavailable, failure, verification, archive path, hash, relationships, and retrieval attempts as applicable. Conversation increments reuse already accepted attachment objects by identity and do not create attachment revisions. Same filename with a different provider ID is a different attachment. Same provider ID with unexpectedly different bytes/hash is an integrity anomaly and is never silently overwritten or treated as a normal revision.


