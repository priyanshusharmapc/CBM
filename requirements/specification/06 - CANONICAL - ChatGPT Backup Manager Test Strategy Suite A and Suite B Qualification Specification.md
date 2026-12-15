# 06 - CANONICAL - ChatGPT Backup Manager Test Strategy Suite A and Suite B Qualification Specification

Source: https://docs.google.com/document/d/1t-HuGhUR8tX1KckpJyB068U24nO45B1Epx3nxbNHCdU
Drive ID: 1t-HuGhUR8tX1KckpJyB068U24nO45B1Epx3nxbNHCdU
Snapshot: 2026-10-12; native revision recorded in SOURCES.json.
Amended: 2026-11-28 (Output Set v2 - five outputs; spec 05 section 43 and registry section 22 are authoritative).

R0 - SEMANTIC IDENTITY TITLE
CHATGPT BACKUP MANAGER TEST STRATEGY, SUITE A AND SUITE B QUALIFICATION SPECIFICATION
SPECIFICATION DOMAIN: Testing, Verification, and Qualification
Deterministic, Adversarial, Visual, Integration, Recovery, Conversion, and Release Proof for the Greenfield Implementation

COMPACT METADATA
Artifact Type: Validation / Qualification Engineering Specification
Canonical Status: Working Canonical Baseline
Scope: All automated and rendered qualification needed before a candidate release can be considered converged
Parent Index: ChatGPT Backup Manager Greenfield Canonical Specification Set
Source Lineage: User-mandated Suite A and Suite B method; Third MASTER defect findings; legacy regression evidence; current UI and external-harness requirements
Personal Account Boundary: Ordinary development, UI recursion, conversion testing, visual QA and destructive qualification use isolated synthetic/local environments or read-only copied fixtures and must not use the user's personal ChatGPT account.

R1 - COMPRESSED CANONICAL INDEX
Suite A: Chromium + direct candidate injection + synthetic ChatGPT SPA/API + deterministic/fault-injected filesystem.
Suite B: packaged candidate userscript executed through every claimed browser/userscript-manager combination, including Chromium/Chrome, Edge and Firefox with Violentmonkey/Tampermonkey where supported, against isolated synthetic/local ChatGPT-compatible test surfaces and real userscript/browser lifecycle semantics.
Unit/component: state, paths, scheduler, settings, normalization, logging, hashing, comparison.
Model/property/fuzz: generated transition and data cases with invariants.
Mutation: deliberately break important behavior and require tests to catch it.
Crash/recovery: terminate at transaction, write, log, retry, conversion, verification, and completion boundaries.
UI QA: actual rendered screenshots, interactions, accessibility, viewport matrix, visible log, compact launcher placement.
Settings integrity: change -> persist -> reload -> UI restored -> runtime effect.
HTTP 500 qualification: immediate retry, defer, late retry, durable issue, later resolution, external recovery.
External harness: independent producer inserts/reorganizes/repairs content and the userscript later recognizes equal accepted authority.
Conversion verification: reopen raw, Markdown, DOCX and independently check fidelity.
Legacy MASTER regressions: permanent tests for false completion, path overflow, signed URL leakage, logger reconciliation, Project Source failures, and other historical defect classes.
Compliance gate: live acquisition cannot be promoted merely because synthetic tests pass.
Release: all mandatory gates and repeated deterministic cycles must pass.

R2 - CANONICAL SINGLE-SENTENCE ESSENCE
A release is acceptable only when the greenfield implementation passes fast deterministic Suite A, cross-browser/userscript-manager Suite B for every claimed supported combination, adversarial state and fault testing, crash recovery, settings and scheduler proofs, external-harness interoperability, source-to-output conversion verification, rendered UI inspection, forensic-log self-verification, and the applicable compliance gate without relying on the user's personal account.

R3 - CANONICAL PARAGRAPH
The test system is built to prove behavior rather than source intent. Suite A provides a deeply controllable synthetic ChatGPT environment where the implementation can be injected directly, remote endpoints can return precisely timed successes and failures, filesystem operations can be corrupted deliberately, and thousands of deterministic state combinations can run quickly. Suite B then runs the actual packaged userscript through every claimed browser/userscript-manager combination, including Chromium/Chrome, Edge, and Firefox with Violentmonkey or Tampermonkey where supported, against isolated synthetic/local ChatGPT-compatible surfaces while exercising real userscript-host, browser-permission, SPA-lifecycle, and injection semantics. Around those suites, unit, integration, model-based, property, fuzz, mutation, crash/recovery, conversion-verification, external-harness, and visual UI tests cover the project's highest-risk invariants. Historical v2.3.14 defects become permanent regression cases even though no legacy code is copied. A final live compatibility smoke is optional and compliance-gated rather than treated as ordinary testing.

R4 - ONE-PAGE MENTAL MODEL
Proof pyramid:

Static/schema/security
-> unit tests
-> component integration
-> Suite A end-to-end
-> property/fuzz/model tests
-> mutation testing
-> crash/recovery
-> conversion and archive verification
-> rendered UI/UX evidence
-> Suite B
-> repeated deterministic qualification cycles
-> compliance-gated live smoke if permitted
-> release evidence package.

Each layer catches a different defect class.

Suite A asks:
Does our product logic work under controlled truth?

Suite B asks:
Does the packaged userscript work in the real userscript host?

Independent verifier asks:
Did the archive actually contain what the product claims?

Rendered UI asks:
Could a human actually see and control what the product claims?

Mutation testing asks:
Would our tests notice if an important rule were broken?

R5 - CANONICAL DEEP INDEX
1. Validation principles
2. Test environment isolation
3. Suite A architecture
4. Synthetic ChatGPT SPA
5. Synthetic API
6. Synthetic corpus generator
7. Filesystem and failure injector
8. Suite B architecture
9. Static and schema tests
10. Unit tests
11. Component integration
12. State-machine/model testing
13. Property and fuzz testing
14. Mutation testing
15. Crash and recovery matrix
16. Settings integrity tests
17. Scheduler/rate/timeout tests
18. HTTP 500 tests
19. Incremental Sync tests
20. External-harness interoperability tests
21. Conversion verification tests
22. Archive verifier tests
23. Forensic logger tests
24. AI troubleshooting evaluation
25. UI rendered evidence
26. Sidebar launcher tests
27. Accessibility tests
28. Viewport matrix
29. Performance and soak
30. Historical MASTER regression set
31. Repeated deterministic cycles
32. Compliance gate
33. Optional live compatibility smoke
34. Release evidence
35. Local terminology registry
36. Definition of converged

R6 - FULL CANONICAL ARTIFACT

1. VALIDATION PRINCIPLE
No release is promoted because:
- source looks clean;
- unit tests pass;
- old tests pass;
- the UI appears plausible in CSS;
- the main loop reached its end.

Every relevant truth surface must be exercised.

2. ISOLATION
Development qualification uses:
- isolated Chromium profiles;
- synthetic conversations;
- temporary filesystem roots;
- controlled extension installs;
- no user backup directory;
- no personal account.

Destructive tests run only on synthetic/temp artifacts.

3. SUITE A DEFINITION
Suite A:
Chromium
+ direct candidate script/application injection
+ synthetic ChatGPT SPA
+ synthetic ChatGPT API
+ synthetic/fault-injected filesystem adapter.

Purpose:
speed, determinism, observability, fault control, generated tests.

4. SUITE A SYNTHETIC SPA
Simulate:
- ChatGPT left sidebar;
- sidebar compact/expanded state;
- workspace/business/profile bottom region;
- conversation route;
- Project route;
- history navigation;
- body replacement;
- React-like DOM rebuild;
- route changes without full reload;
- launcher target deletion/recreation;
- focus/keyboard behavior.

The synthetic DOM should expose semantic anchors rather than matching one frozen ChatGPT DOM forever.

5. SYNTHETIC API
Fixtures for:
- General conversation pages;
- Starred;
- Archived;
- Projects;
- Project conversation pages;
- conversation detail;
- Project Source metadata/body;
- attachment metadata/body.

Fault injection:
401
403
404
408
425
429 with Retry-After
429 without Retry-After
500
502
503
504
connection failure
slow headers
slow streaming body
stalled body
malformed JSON
truncated JSON
wrong conversation ID
repeated pagination cursor
inconsistent total
empty page anomaly
missing attachment
unavailable Source

6. SYNTHETIC CORPUS GENERATOR
Generate:
- zero-message shell;
- one-message;
- thousands of messages;
- huge message;
- branch-rich mapping;
- regenerated assistant branches;
- edited branches;
- Unicode;
- emoji;
- code;
- Markdown special characters;
- tables/lists;
- duplicate titles;
- Windows reserved names;
- long names;
- Projects with zero Sources;
- Projects with hundreds of Sources;
- many attachments;
- attachment duplicate names;
- remote-missing historical conversation;
- malformed mapping;
- cycle;
- missing parent;
- external imported conversation.

7. FILESYSTEM ADAPTER
Suite A filesystem can simulate:
permission denied
directory permission revocation
full disk/quota
path too long
write interruption
flush failure
rename failure
copy failure
readback corruption
same-size corruption
collision
concurrent writer
external modification
orphan file
incomplete transaction

8. SUITE B DEFINITION
Suite B:
packaged candidate userscript
+ every claimed browser/userscript-manager combination
+ Chromium/Chrome, Edge, and Firefox
+ Violentmonkey/Tampermonkey where supported
+ Greasemonkey only if intentionally claimed
+ isolated synthetic/local ChatGPT-compatible test surfaces
+ real browser/userscript-host lifecycle and permission semantics
+ controlled File System Access behavior where feasible.


Purpose:
prove actual delivery environment.

9. SUITE B INSTALLATION
Use isolated profile.

Install exact release candidate.

Disable/remove old backup userscripts in test profile.

Record:
ViolentMonkey version
Chromium version
candidate hash
test environment revision.

10. STATIC AND SCHEMA TESTS
Check:
syntax
lint
build
forbidden Drive/OAuth runtime dependencies
schema parse
contract version consistency
settings schema consistency
event schema consistency
no embedded secret
no legacy source dependency/import.

11. UNIT TESTS
Unit coverage includes:
canonical IDs
settings normalization/migration
path sanitization
path budgets
collision
Retry-After parser
structured HTTP status classifier
scheduler jitter
timeout classifier
candidate comparison
active path extraction
normalized model
hash canonicalization
redaction
issue-state lifecycle
run outcome evaluator
transaction transitions.

12. COMPONENT INTEGRATION
Examples:
scanner + API
scheduler + acquisition
acquisition + buffer
processing + archive transaction
settings + UI + persistence
logger + storage + index
transformer + verifier
catalog + record manifests
issue registry + retry resolution
external reconciliation + verifier.

13. STATE-MACHINE TESTING
Generate legal and adversarial sequences across:
pending
acquiring
retry_wait
processing
pause
skip
cancel
resume
failure
verification
commit.

Reject invalid transitions or handle them explicitly.

14. PROPERTY TESTING
Permanent properties:
Every selected object has exactly one final allowed state.
No accepted object has two canonical paths.
No path exceeds planned budget.
No incomplete transaction is accepted.
No verified completion exists when verifier fails.
Remote missing never auto-deletes accepted local content.
Manual Resume never auto-starts.
Settings after reload equal effective runtime settings.
Scheduler concurrency never exceeds bound.
Signed secrets never appear in logs.

15. FUZZ TESTING
Fuzz:
titles
Unicode
message content
ordering
network timing
retry sequences
pagination
file sizes
folder structures
external mutations
log event payload size.

16. MUTATION TESTING
Create controlled mutants such as:
mark failed conversation complete
ignore Project Source failure
skip hash check
disable settings persistence
bypass scheduler
remove 429 cooldown
disable signed URL redaction
break collision suffix
accept wrong conversation ID
omit final Markdown message
omit final DOCX message
accept incomplete transaction.

Tests must kill meaningful mutants.

17. CRASH MATRIX
Terminate browser/process:
before transaction prepare
after prepare
mid raw write
after raw write
mid normalized write
mid Markdown
mid DOCX
mid hash
before catalog stage
after catalog stage
during verifier
after commit before cleanup
during logger flush
during retry wait
during 429 cooldown.

After restart:
prior accepted state remains valid
incomplete transaction visible
no false completion
manual recovery available
no automatic network Resume.

18. SETTINGS INTEGRITY TEST TEMPLATE
For every setting:
read default
change via UI
assert canonical setting state
assert persistent store
reload
assert UI value
run behavior that depends on setting
assert runtime effect
reset default
assert reset.

Prefer generation from settings schema.

19. SCHEDULER TESTS
Prove:
request concurrency bound
randomized delays inside configured range
seeded deterministic test sequence
pressure widening
healthy recovery
Retry-After
429 global cooldown
5xx deferral
late retry
long header timeout
long body idle timeout
overall timeout
cancel while waiting
pause stops new acquisition
no scheduler bypass.

20. HTTP 500 TESTS
Cases:
500 then success
multiple 500 then success
deferred 500 then late success
persistent 500 issue
issue survives reload
later manual Retry resolves
external harness recovery resolves
title/ID/Project retained
resolved history retained.

No mobile spoof test is included because it is not an authorized feature.

21. FULL EXPORT END-TO-END
Run mixed corpus:
General + Projects + Starred + Archived + attachments + Sources.

Verify:
selection
acquisition
retry
processing
file outputs
catalog
manifest
issues
logs
verification
completion.

22. INCREMENTAL SYNC TESTS
Cases:
new conversation
unchanged
safe continuation
metadata enrichment
repair missing local file
remote older
remote missing retained
suspicious truncation
wrong ID
external modification
same-size corruption
attachment repair
Source repair.

23. CURRENT THREAD TESTS
Navigate during operation.

Prove:
captured conversation ID remains correct
route change cannot misplace output
Project context comes from validated snapshot
ordinary archive contract used.

24. EXTERNAL HARNESS INTEROPERABILITY
Build a reference harness that does not import production archive writer code.

Test:
add recovered General conversation
add recovered Project conversation
add attachments
add Sources
resolve prior 500
reorganize path contract-compliantly
application reopen
accepted equality
Sync does not redownload only because producer differs
invalid external mutation becomes problem
interrupted external transaction not accepted.

25. CONVERSION VERIFICATION TESTS
For each deterministic fixture:
raw parse
normalized identity/message sequence
Markdown content
DOCX semantic content
hashes
record manifest
catalog relation.

The Markdown/DOCX source-reopen verification concept is the only LLM Archiver pattern adopted.

26. ARCHIVE VERIFIER TESTS
Inject:
missing file
extra orphan
wrong hash
wrong catalog path
stale record
unresolved transaction
bad completion marker
bad issue resolution
wrong contract version.

Verifier must identify each discrepancy.

27. FORENSIC LOGGER TESTS
Prove:
human summary is at top/front
state transitions logged
request attempts correlated
retry/cooldown logged
filesystem transaction logged
verification logged
redaction
signed URL redaction
truncation accounting
pre-init overflow accounting
occurred_at vs persisted_at
capture ordinal
logger health
quiescent finalization
index/event count
hash-chain verification
no queue debt.

28. AI TROUBLESHOOTING EVALUATION
Inject known failure.

Provide another AI only:
relevant canonical docs
human summary
forensic event log
issue record
verifier report.

Evaluation question:
Can it identify failing subsystem, affected object, sequence, and safe next action?

The goal is evidence sufficiency, not chain-of-thought matching.

29. UI RENDERED QA
Workflow:
launch
settle
screenshot
inspect
interact
screenshot
inspect DOM/accessibility/state
resize
repeat.

Source inspection is not UI proof.

30. SIDEBAR LAUNCHER TESTS
Verify:
small icon
correct semantic bottom placement
above workspace/business/profile controls where available
collapsed sidebar behavior
tooltip
ARIA label
menu open/close
Escape
outside click
no duplicate after rerender.

31. FOREGROUND MANAGER TESTS
Verify:
uses available viewport
no clipped actions
detailed run lanes
visible log
problems
settings
large lists
completion view
responsive resize.

32. VIEWPORT MATRIX
1920x1080
1600x900
1440x900
1366x768
1280x720
1024x768

33. UI FAILURE STATES
Render and inspect:
idle
scan
large selection
active run
pause
429 cooldown
500 retry
persistent 500
attachment failure
Source failure
filesystem fatal
cancel confirmation
recovery available
verification
verified complete
partial
failed
logger degraded
external modification.

34. ACCESSIBILITY
Keyboard navigation
visible focus
icon label
dialog semantics
menu semantics
screen-reader major state messages
reduced motion
contrast
no color-only status.

35. PERFORMANCE AND SOAK
Escalating corpus:
100 conversations
1,000
several thousand
large messages
many files.

Measure:
memory
DOM/log rendering
buffer high-water
scan time
processing throughput
verification time
UI responsiveness.

Exact supported scale is finalized after measurement.

36. PERMANENT HISTORICAL MASTER REGRESSIONS
Even with greenfield code, preserve tests for old defect classes:
false complete after conversation failure
processing counts failures as completion
attachment path budget overflow
Project Source path budget overflow
archive-wide filesystem permission misclassification
collision suffix escaping budget
rejected history escaping budget
arbitrary numeric text parsed as HTTP status
Project Source failure ignored by completion
signed AWS URL credentials logged
logger finalization/index mismatch
logger health green after persistence failure
silent forensic truncation
silent pre-init overflow
occurrence/persistence chronology confusion
global browser error misattribution
failed run-attempt history overwritten.

Drive-only O(n^2) forensic persistence is obsolete and must not appear in new runtime.

37. DETERMINISTIC QUALIFICATION CYCLES
Run at least five repeated cycles on frozen deterministic fixtures before candidate promotion.

Exact-byte compare where byte determinism is promised.

For DOCX, compare canonical semantic extraction and stable package expectations rather than assuming whole ZIP bytes are deterministic.

38. COMPLIANCE GATE
Before live acquisition is enabled:
review current applicable OpenAI terms/agreement
record source and scope
confirm mechanism permitted
confirm no bypass behavior
confirm account/workspace authorization
confirm request policy.

Current official terms entrypoint:
https://openai.com/policies/

A synthetic green suite cannot override a compliance restriction.

39. LIVE COMPATIBILITY SMOKE
Only if permitted and needed after all local gates pass.

Use:
isolated profile
disposable/test account or explicitly authorized test workspace
non-sensitive synthetic chats
minimum requests.

The user's personal account is excluded unless explicitly authorized and compliance basis is clear.

40. RELEASE EVIDENCE
Store:
source revision/hash
package hash
archive contract version
settings schema version
test inventory
Suite A results
Suite B results
fuzz/property/mutation summary
crash matrix results
conversion verification
archive verification
UI screenshots/evidence
forensic logger self-test
compliance status
known limitations
release decision.

41. LOCAL TERMINOLOGY REGISTRY
Suite A: direct-injection synthetic qualification environment.
Suite B: packaged-userscript qualification across every claimed browser/userscript-manager combination against isolated synthetic/local test surfaces.
Mutation Test: intentional implementation defect used to measure whether tests detect meaningful breakage.
Model-Based Test: generated state-transition test derived from allowed runtime model.
Crash Matrix: controlled termination at critical persistence boundaries.
Converged: implementation, specification, archive state, UI evidence, and qualification all agree with no release-blocking discrepancy.

42. DEFINITION OF CONVERGED
The release is converged only when all mandatory gates pass, no open P0/P1 correctness defect remains, the rendered UX satisfies the operator requirements, the independent verifier agrees with archive/run truth, external-harness interoperability works, the forensic log can support troubleshooting, and every enabled live acquisition mechanism has a documented compliance basis.


37. 2026-10-03 TRACEABILITY AND CONVERSION-VERIFICATION ADDENDUM

Stable requirement registry:
08 - CANONICAL - ChatGPT Backup Manager Spec Kit Traceability and Stable Requirement Registry

Mandatory conversion-verification regressions now include:
- required artifact existence against manifest/record contract (REQ-VERIFY-002);
- discovered/source versus rendered message/record counts (REQ-VERIFY-003);
- representative source sampling across multiple regions, including opening and trailing content (REQ-VERIFY-004);
- hard failure on material evidence-coverage loss (REQ-VERIFY-005);
- explicit pass/warn/fail result model (REQ-VERIFY-006);
- clean verified-complete status blocked by mandatory conversion failure (REQ-VERIFY-007).

Research basis:
Navigator / Indexing Project successor conversion-verification evidence inspected on 2026-10-03.

Compliance qualification:
REQ-API-008 is a release/implementation gate. Synthetic tests may model acquisition behavior, but Suite B or any later live compatibility smoke must not turn into live automated ChatGPT acquisition unless the applicable agreement and exact chosen service surface provide a clear permitted basis or explicit authorization.

The personal-account prohibition remains unchanged.

38. ECOSYSTEM-RESEARCH QUALIFICATION ADDENDUM - 2026-10-03

38.1 Ingestion-source qualification matrix
Suite A must support deterministic fixtures for:
- structured complete official-export source;
- structured partial source;
- DOM fallback containing only a virtualized suffix;
- manual recovery source;
- source with unresolved citations;
- source with missing attachment bytes;
- source with Canvas/artifact/tool content;
- source with provider-exposed reasoning summary;
- source with unknown/new content block type.

Expected rule:
a syntactically successful render cannot erase or upgrade source-completeness state.

38.2 Long virtualized conversation regression
Create fixtures where:
- canonical source contains hundreds/thousands of turns;
- simulated visible DOM contains only recent turns;
- “show more”/lazy/virtualized presentation is incomplete.

Pass criteria:
- canonical source-driven Markdown/DOCX include all accepted turns;
- DOM fallback is classified partial unless independently proven complete;
- count/representative-snippet verification catches suffix-only output.

38.3 Markdown fidelity suite
Add deterministic cases for:
- nested lists;
- GFM tables and alignment;
- inline/display math;
- code blocks containing backticks/fence collisions;
- language identifiers;
- blockquotes;
- ordinary links;
- duplicate citations;
- unresolved citations;
- attachments/artifacts;
- Deep Research sources;
- Unicode;
- very long lines;
- provider-exposed auxiliary blocks.

Independent validator must parse/lint/round-trip generated Markdown and compare semantic structure to normalized source.

38.4 DOCX fidelity and portability suite
Generate DOCX from normalized fixtures and verify:
- OPC/ZIP package is structurally valid;
- expected WordprocessingML parts exist;
- text/message counts reconcile;
- role headings/order survive;
- code/tables/lists/links/images appear where supported;
- unsupported rich content has explicit fallback representation;
- package re-open/extraction succeeds through an implementation independent from the renderer.

Compatibility evidence:
- supported Microsoft Word-compatible open/read path;
- LibreOffice open/read smoke where feasible;
- Google Docs import/view smoke where feasible.

A renderer using altChunk alone cannot satisfy the canonical DOCX portability gate.

38.5 Official-export ingestion
Fixture official conversations.json inputs must:
- discover expected conversations;
- preserve branch/raw identity;
- normalize through the same schemas;
- allocate the same canonical identities/path rules;
- generate required outputs;
- pass the same verifier as any other producer.

38.6 Offline Reader optional qualification
If built:
- no network required after archive generation;
- no runtime CDN dependency;
- sanitized rendering;
- index deletion/rebuild;
- local search correctness;
- canonical identity links;
- attachment/image access;
- long-chat navigation;
- reader cache deletion leaves canonical archive untouched.

38.7 Redacted Share Copy optional qualification
If built:
- canonical files remain byte-identical;
- test credential classes are redacted;
- redaction count/report matches transformations;
- known non-secret content remains;
- warning about heuristic incompleteness is present;
- share-copy provenance identifies source canonical object/version.

38.8 Packaging scale
Stress packaging with large synthetic corpora/assets.
Pass criteria:
- bounded memory behavior within defined planning limits;
- cancellation leaves canonical archive intact;
- package failure does not misreport canonical archive commit as failed;
- package integrity can be independently verified.

38.9 Filename/path edge cases
Include:
- Windows reserved names;
- illegal characters;
- Unicode;
- extremely long titles;
- duplicate titles;
- collision suffixes;
- nested Project/Source/attachment paths.

38.10 Dependency/offline security test
Any archive-critical dependency or bundled runtime-asset version/hash change invalidates prior qualification evidence for affected behavior until the relevant dependency/offline, contract, conversion, security/privacy, Suite A/B, visual, and compatibility tests are rerun. Release evidence must identify the dependency/lockfile state against which the qualification passed.
Block network access during verifier/reader/output operations that are expected to be local.
Unexpected CDN/dependency fetch is a failure.

38.11 License/provenance release evidence
Release evidence includes the dependency/license inventory for archive-critical libraries.
GPL/AGPL ecosystem code is not incorporated unless an explicit approved licensing decision and required notices/source obligations are present.

39. SECOND-PASS QUALIFICATION DELTAS - 2026-10-03

39.1 Pagination termination fixtures
Add deterministic cases for:
- normal final-page termination;
- opaque/base64-style cursor values;
- repeated cursor;
- two-cursor cycle;
- page with no progress;
- malformed response envelope;
- identity mismatch;
- older page missing optional identity fields;
- page/byte bound reached before end;
- provider error mid-chain.

Pass rule:
only proven termination can support complete source status.

39.2 Unknown/future content fixtures
Inject:
- unknown message/content type;
- unknown asset category;
- new metadata field;
- unknown but supported-envelope workspace hint;
- unsupported response envelope.

Pass rule:
known data remains usable, unknown raw evidence is preserved or explicitly rejected, no semantic guessing occurs, and no cross-workspace leakage/routing results.

39.3 Multi-axis completion tests
Cover:
- conversations complete + assets complete;
- conversations complete + assets partial;
- source partial + outputs valid;
- outputs valid + verifier failed;
- verifier valid + logger degraded.

UI/final run state must not collapse these to one misleading green success.

39.4 DOCX implementation-independence test
The test harness must prove that the DOCX semantic verifier does not call the production DOCX generation implementation as its parser of record.
Use an independent parser/render path plus package-level OOXML inspection.

39.5 Browser x userscript-manager matrix
Release qualification records explicit result per claimed combination.
Initial intended matrix includes:
- Chrome/Chromium + Tampermonkey;
- Chrome/Chromium + Violentmonkey;
- Edge + Tampermonkey;
- Edge + Violentmonkey;
- Firefox + Tampermonkey where available;
- Firefox + Violentmonkey;
- Greasemonkey combinations only if explicitly supported.

A metadata warning is not automatically failure; actual runtime/support contract determines pass/fail.

39.6 Sanitized troubleshooting-bundle privacy test
Synthetic secrets/identifiers placed in detailed forensic state must not appear in the derived compatibility bundle.
Test token, cookie, email, IDs, titles, filenames, signed URL query credentials, private bodies and high-entropy user-agent strings.
Also verify that useful coarse version, capability, status, pagination and verifier/logger diagnostics remain.

39.7 Split-volume package tests
If the optional feature is built:
- all parts present -> merge success;
- missing part -> refusal;
- duplicate identical part -> deterministic handling;
- conflicting duplicate path -> refusal;
- partial/stopped index -> merged output retains partial status;
- unsupported ZIP/ZIP64 boundary -> visible refusal, not corrupt archive.

40. QUALIFICATION OF FINALIZED BRANCH, INDEX, SEMANTIC, AND PRESENTATION DECISIONS

40.1 Canonical branch fixtures
Fixtures must include:
- no branching;
- regenerated assistant siblings;
- edited user prompt branches;
- multiple branch points;
- explicit current_node/current-active-path selection;
- misleading timestamp order where active path cannot be inferred from newest timestamp alone.

Pass:
- Raw JSON preserves complete source tree.
- Normalized JSON preserves complete normalized branch structure and identifies canonical path.
- the reading copies follow the provider-designated current active path; Full Fidelity Markdown follows it and appends the alternate branches.
- alternative branches remain available to derived branch/reader inspection without polluting canonical transcript.

40.2 Exchange/Message numbering
Test:
- normal alternating messages;
- consecutive User messages;
- consecutive Assistant/tool/result events;
- missing optional source events;
- unusual role sequences.

Pass:
- every actual canonical-path message has one unique Message Number;
- Exchange grouping is deterministic;
- no fake blank Assistant/User messages are fabricated;
- role is source-derived, not inferred from odd/even parity.

40.3 Complete Prompt Index
Test Prompt Index with:
- 1 prompt;
- 500+ prompts;
- 5,000-word user prompt;
- multiline prompt;
- code-heavy prompt;
- table/list prompt;
- Unicode prompt.

Pass:
- every user prompt appears verbatim in full;
- source hash/text comparison proves zero truncation;
- no ellipsis/preview substitution;
- every index navigation target resolves to correct transcript location.

40.4 Full Fidelity inclusion
Fixtures include every normalized content type supported by schema.

Pass:
Full Fidelity includes every semantically meaningful normalized event in source order, including timestamps, tool calls/results, execution, searches, provider-exposed reasoning/thinking data, Deep Research activity, artifacts, multimodal references, system/source events, and explicit unknown blocks.

Raw-only low-level flags/IDs do not need prose duplication but remain recoverable from Raw/Normalized JSON.

40.5 Deep Research
Fixtures include report body, citations, source lists, separate research/source/activity structures, code/tables and unavailable/sandbox-recovery cases.

Pass:
- standard and Full Fidelity contain complete report and required available sources;
- ordering agrees with source sequence;
- Full Fidelity preserves additional activity structures;
- incomplete source/activity capture cannot pass as complete.

40.6 Folder-layout oracle
Generate General and Project archives with attachments and Sources.

Verify exact conceptual layout:
General/<Conversation>/
Projects/<Project>/Project Attachments/
Projects/<Project>/Project Sources/
Projects/<Project>/Conversations/<Conversation>/.

Verify conversation outputs and Attachments subfolder.

Filename sanitization tests replace forbidden characters with spaces, collapse repeated whitespace, trim, preserve original source title in metadata, and exercise reserved/empty fallback.

40.7 Collision timeout
Simulate true collision.

Verify:
- prompt visible;
- ten-second decision window;
- manual selection works;
- timeout allocates next Version N;
- existing unrelated object unchanged;
- event durable in collisions/run report;
- final Results shows automatic decision/path.

Also prove same canonical identity at same path routes to incremental update and not collision flow.

40.8 Incremental anti-downgrade model
Starting from accepted revision N, generate candidates that are:
- identical;
- strict continuation;
- safe metadata enrichment;
- valid repair;
- older;
- missing identity;
- wrong conversation;
- wrong Project;
- missing previously accepted nodes;
- changed accepted nodes;
- top-level data regression;
- truncated canonical path;
- pagination-incomplete;
- fewer messages/nodes/assets;
- malformed;
- source-completeness unknown.

Pass:
only contract-safe candidates can reach promotion.
Every unsafe candidate leaves accepted revision byte/state authority intact.

40.9 Crash points during promotion
Terminate execution after each phase:
staging acquisition
source validation
comparison
normalization
Markdown
DOCX
asset handling
verification
SQLite candidate transaction
filesystem promotion
index commit
completion marker/report.

After restart:
- accepted pre-run state remains authoritative or transaction recovery completes deterministically;
- no half-promoted candidate is treated current;
- no index/filesystem split-brain remains after recovery/fixpoint.

40.10 Revision ledger
Run repeated checks with changed and unchanged source.

Verify:
- sync_check_count advances on checks;
- increment_count only advances on accepted changed revision;
- accepted_revision_number monotonic;
- previous/current hashes linked;
- repair/rejected counts independent;
- run IDs and acceptance classifications recorded.

40.11 Semantic revision slots
For accepted revisions 1 through 4:
- derive R0-R4 only for revision 1;
- leave later semantic rows empty;
- verify current_revision=4, latest_semantic_revision=1, semantic_lag_increments=3;
- verify revision-1 R0-R4 remains preserved and explicitly revision-bound, not deleted or declared false.

Then derive revision 4 and verify lag closes while older semantic history remains.

40.12 Harness contract tests
Use an independent synthetic harness.

Valid write:
- correct conversation;
- correct revision/fingerprint;
- allowed semantic columns only;
- provenance present.

Invalid writes:
- stale fingerprint;
- non-existent revision;
- attempt to change deterministic hash/path/count;
- missing provenance;
- incompatible schema;
- malformed R0-R4.

Pass:
valid semantic transaction accepted; invalid writes fail without deterministic-state mutation.

40.13 SQLite rebuild and hierarchy
Destroy/recreate deterministic index from archive files/manifests in a controlled copy.

Verify:
- stable conversation/Project relationships;
- current revisions/counts/hashes;
- hierarchy sort/view matches filesystem conceptual order;
- raw/normalized/MD/DOCX bytes are not stored as the canonical content body in SQLite;
- semantic rows preserve/reassociate through stable conversation+revision/fingerprint identity as specified.

40.14 Archive System bootstrap
Initialize a blank archive.

Verify presence and discoverability of:
- START HERE;
- Archive Contract;
- SQLite/Index Contract;
- R0-R4 Semantic Guide;
- source-binding procedure;
- harness read/write protocol;
- incremental safety/revision contract;
- verification/recovery/collision guide;
- machine/database schemas;
- Source Methodologies;
- Source Register.

A fresh synthetic harness is given only archive root and must locate instructions/schema/work queue without prior thread context.

40.15 Governing methodology source integrity
Verify bundled/adapted methodology records retain source lineage for:
- Canonical Semantic Document Authoring;
- Master File Table for AI-Readable Knowledge Bases;
- Master File Table Operating Contract.

Verify exact configured source identity/revision/fingerprint/locator fields are present according to release schema.

40.16 Recursive visual QA
Visual quality is a mandatory Suite A loop, not manual user cleanup.

Test corpus includes deterministic synthetic fixtures and read-only copied representative conversations from Navigator/LLM Conversations.

For every styling iteration:
1. generate the reading copies (Markdown, DOCX) and Full Fidelity Markdown;
2. render locally;
3. capture screenshots/pages;
4. model visually inspects hierarchy, spacing, typography, prompt index, role differentiation, tables, code, math, citations, Deep Research, attachments, long prompts and page breaks;
5. defects become renderer/style changes;
6. regenerate;
7. repeat until visual acceptance.

Never modify the Navigator source corpus.

40.17 Suite B browser x manager coverage
Suite B qualifies every claimed browser/userscript-manager combination with the packaged real userscript against isolated synthetic/local ChatGPT-compatible test surfaces.

At minimum evaluate intended support for:
- Chromium/Chrome + Violentmonkey;
- Chromium/Chrome + Tampermonkey;
- Edge + Violentmonkey;
- Edge + Tampermonkey;
- Firefox + Violentmonkey;
- Firefox + Tampermonkey where available;
- Greasemonkey only if explicitly claimed.

Store explicit pass/fail/not-supported evidence per combination.

40.18 Output beauty and completeness gate
Release fails when:
- content is truncated even if attractive;
- Prompt Index shortens any user prompt;
- output is complete but materially unreadable/disorganized;
- DOCX/Markdown visual regression exceeds accepted baseline;
- internal navigation is broken;
- long conversations become operationally unusable.

Completeness and visual polish are co-equal acceptance dimensions.

40.19 Accepted Raw retention-window qualification
Create at least five successive safe accepted conversation revisions.
Verify after each promotion:
- current Raw revision advances monotonically;
- the current accepted Raw Conversation.json remains at the conversation-folder root;
- when an accepted revision stops being current but remains inside the retention window, its complete Raw JSON and revision manifest are preserved under the same conversation folder at Revisions/Revision <NNNN>/;
- Revisions/ is a sibling of Attachments/, not a global detached revision tree;
- rejected/suspicious candidates are preserved separately under the conversation-local Revisions/Rejected Candidates/ area and do not count toward the three accepted-revision retention window;
- all required current derivatives correspond to the new accepted Raw revision;
- the latest three accepted complete Raw revisions are retained in total, counting the current root Raw plus up to two historical accepted revision folders;
- once revision 4 is accepted and fully closed, revision 1 becomes eligible for pruning; once revision 5 is fully closed, revision 2 becomes eligible;
- pruning never occurs before derivative generation, verification, SQLite/index commit, and semantic-work-cue creation are complete;
- an injected crash before closure may leave extra retained revisions but never prematurely removes required rollback history;
- the durable revision ledger preserves metadata/hashes for aged-out Raw revisions.

40.20 Full downstream-regeneration qualification
Starting from accepted revision N with valid current Normalized JSON, the reading copies, and Full Fidelity Markdown, accept a changed Raw revision N+1.
Verify:
- every current derivative is regenerated from N+1 rather than patched from N;
- all derivative hashes/source bindings point to N+1;
- no current output remains source-bound to N after promotion closes;
- the prior derivative set stays authoritative during staging/verification and is replaced only after the new set passes;
- historical Raw revision N can be used in a controlled test to deterministically recreate its derivative content if needed.

40.21 Attachment immutability and non-versioning qualification
Test:
- same filename + different provider attachment IDs -> two distinct logical attachments;
- same provider ID referenced by multiple conversation revisions -> one accepted attachment object, no revision copies;
- accepted attachment missing on a later run -> preserve accepted bytes and mark current availability/retrieval state without deleting;
- same provider ID unexpectedly returns different bytes/hash -> integrity anomaly, no silent overwrite and no normal attachment revision creation;
- attachment counts/relationships remain auditable across conversation revisions.

40.22 Independent per-conversation commit regression
Commit conversation A through accepted Raw, current derivatives, SQLite/index state, and verification. Then force conversation B to fail or be cancelled before its promotion closes.
Verify:
- conversation A remains accepted, readable, indexed, and verified;
- no run-level failure, cancellation, retry exhaustion, or later-object corruption rolls conversation A back;
- conversation B remains failed, pending, or recoverable according to its own object state;
- run reporting exposes partial completion without conflating conversation A's successful commit with conversation B's failure;
- Resume/Retry begins from durable per-object state rather than repeating or invalidating conversation A.


