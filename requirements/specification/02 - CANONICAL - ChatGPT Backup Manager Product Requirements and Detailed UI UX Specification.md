# 02 - CANONICAL - ChatGPT Backup Manager Product Requirements and Detailed UI UX Specification

Source: https://docs.google.com/document/d/1RuxvzXXJSj0YOysM1acfnfER-grtpIxCO_KgR2wCfs4
Drive ID: 1RuxvzXXJSj0YOysM1acfnfER-grtpIxCO_KgR2wCfs4
Snapshot: 2026-10-12; native revision recorded in SOURCES.json.
Amended: 2026-11-28 (Output Set v2 - five outputs; spec 05 section 43 and registry section 22 are authoritative).

R0 - SEMANTIC IDENTITY TITLE
CHATGPT BACKUP MANAGER PRODUCT REQUIREMENTS AND DETAILED UI UX SPECIFICATION
SPECIFICATION DOMAIN: Product and UX Requirements
Operator-Facing Requirements for Export, Sync, Recovery, Settings, Problems, Logs, and Full-Viewport Interaction

COMPACT METADATA
Artifact Type: Product Requirements / UI UX Engineering Specification
Canonical Status: Working Canonical Baseline
Scope: User-visible behavior and functional scope of the greenfield ChatGPT Backup Manager
Parent Index: ChatGPT Backup Manager Greenfield Canonical Specification Set
Source Lineage: Current user requirements; legacy v2.3.14 behavioral evidence and UI lessons; Third MASTER correctness findings
Research State: GreasyFork/ViolentMonkey ecosystem research has been completed and accepted findings are integrated into the owning specifications and stable requirement registry; future research remains just-in-time through the Research Intake document.

R1 - COMPRESSED CANONICAL INDEX
Product scope: Full Export, Incremental Sync, Current Thread, Recovery, Manual Resume, Retry, Problems, Verify Archive.
Data scope: General, Projects, Starred, Archived, attachments, Project Sources; Library disabled.
Outputs: Raw Conversation.json, Normalized Conversation.json, the reading copies Conversation.md and Conversation.docx, and Conversation - Full Fidelity.md.
Persistent launcher: tiny icon-only download/backup control near the bottom of ChatGPT's left sidebar above workspace/business/profile controls.
Foreground manager: large, detailed, viewport-filling operational application rather than a light/minimal dialog.
Dashboard: destination, archive health, last run, unresolved problems, last verification, resumable state.
Scan and Select: scopes, search, Project/date/state filters, grouped/individual selection, counts.
Current Run: acquisition lane, processing lane, scheduler, buffer, filesystem, transaction, errors, verification.
Visible Logs: detailed live forensic events with filters and jump-to-error behavior.
Problems: persistent HTTP 500 registry plus attachment/Source/integrity/filesystem/verification problems.
Settings: visible effective values, persistent across reload, proven to alter runtime behavior.
Completion: truthful final state based on all selected objects and verification, never merely loop termination.
Responsive UX: use most available viewport in foreground, preserve operability at common desktop sizes.

R2 - CANONICAL SINGLE-SENTENCE ESSENCE
The Backup Manager must behave like a detailed operator console with a tiny unobtrusive ChatGPT-sidebar launcher and a large foreground workspace that exposes every major backup, sync, retry, filesystem, verification, settings, logging, and problem state clearly enough that the human always knows what is happening and can control or diagnose it.

R3 - CANONICAL PARAGRAPH
The product combines a discreet sidebar entry point with a deliberately information-rich foreground application. The collapsed launcher should look native to the ChatGPT sidebar, using only a small backup/download icon positioned near the bottom above the workspace/business/profile expansion area, while the opened Backup Manager should occupy most of the available viewport and use that space to make complex state understandable rather than hide it. The user can scan supported ChatGPT scopes, search and select conversations and Project Sources, configure persistent options, run Full Export or Incremental Sync, back up the Current Thread, recover or manually resume interrupted work, inspect a persistent problem registry, view detailed live forensic events, and independently verify an archive. The interface must distinguish acquisition, processing, waiting, retry, cooldown, filesystem, transaction, and verification states, and every count shown must reconcile with actual run state.

R4 - ONE-PAGE MENTAL MODEL
The UI has two presentation modes.

Compact mode:
ChatGPT sidebar -> small icon -> compact action menu.
This mode is intentionally tiny and nonintrusive.

Foreground mode:
large Backup Manager -> Dashboard | Scan & Select | Run | Sync | Recovery | Problems | Verification | Logs | Settings.

The main operator questions are always answerable:
What am I doing?
What is it doing right now?
Which conversation or file is affected?
Is it waiting by design or stuck?
What request is active?
When is the next retry?
Did anything fail?
What was already written safely?
What remains?
What settings are active?
Did verification pass?
Where is the detailed troubleshooting evidence?

The interface is detailed by design. Complexity is organized through hierarchy, filters, tabs/sections, drill-down, and virtualization rather than removed.

R5 - CANONICAL DEEP INDEX
1. Product goals and supported workflows
2. Data scope and exclusions
3. Output-format controls
4. Sidebar launcher placement and behavior
5. Foreground application sizing and layout
6. Dashboard
7. Scan and inventory
8. Search, filtering, and selection
9. Full Export execution UI
10. Incremental Sync planning and execution UI
11. Current Thread workflow
12. Recovery and Manual Resume
13. Problems and HTTP 500 registry
14. Visible live forensic log
15. Persistent Settings
16. Pause, Skip, Retry, Cancel
17. Verification UI
18. Completion and review
19. External-harness reconciliation visibility
20. Accessibility, focus, responsiveness, and density
21. UI truth and count reconciliation
22. Non-goals and disabled features
23. Local terminology registry
24. UI acceptance tests

R6 - FULL CANONICAL ARTIFACT

1. PRODUCT GOALS
The product is a detailed local backup manager for ChatGPT conversation data.

It supports:
- Full Export;
- Incremental Sync;
- Current Thread backup;
- Recovery from an existing archive;
- Manual Resume;
- Retry Failed;
- Retry Failed Project Sources;
- Verify Existing Archive;
- Problems review;
- detailed live logs.

2. DATA SCOPE
Supported:
- General conversations;
- Project conversations;
- Starred conversations;
- Archived conversations;
- Projects and Project metadata;
- Project Sources;
- conversation attachments and retrievable referenced files.

A conversation may belong to multiple scan scopes. Deduplication uses canonical identity rather than scope membership.

Library:
disabled and unsupported in the current specification.

3. OUTPUTS
Raw conversation JSON is mandatory.
Normalized JSON is enabled as a canonical derived machine-readable output.
Markdown includes the noise-free reading copy and the Full Fidelity record (with a complete verbatim Prompt Index and alternate-branch appendix), both deterministic.
DOCX is the beautified reading copy (Conversation.docx) with native equations; Full Fidelity DOCX is retired.

HTML is not part of the current baseline.

The UI may expose toggles for derived outputs if the product later allows disabling them, but raw JSON remains mandatory.

4. SIDEBAR LAUNCHER
The old oversized Bulk Export button is rejected.

The persistent ChatGPT integration should use:
- one small icon;
- backup/download visual;
- no persistent text label;
- accessible name and tooltip;
- visual size similar to nearby ChatGPT sidebar controls;
- placement near the bottom of the left sidebar, immediately above workspace/business/profile expansion controls when the current ChatGPT DOM provides a stable semantic anchor.

The implementation must not rely on fixed screen coordinates.

If ChatGPT changes its DOM, placement falls back to the nearest semantically appropriate sidebar action region.

5. SIDEBAR ACTION MENU
Clicking the small icon opens a compact menu similar in interaction weight to ChatGPT sidebar expansion menus.

Suggested actions:
- Open Backup Manager;
- Full Export;
- Current Thread;
- Incremental Sync;
- Resume/Recovery when available;
- Verify Archive;
- Problems, with unresolved count if nonzero.

The action menu closes on:
- Escape;
- outside click;
- selection.

6. FOREGROUND APPLICATION
When opened, the Backup Manager should use most of the available viewport.

It should not remain a narrow 500px card when the browser has large desktop space.

Target:
- high viewport width;
- high viewport height;
- responsive margins;
- internal panes use available space;
- large lists/logs use virtualization or bounded scroll containers;
- primary actions remain visible;
- no clipping.

The application can be minimized back to the small launcher.

7. PRIMARY NAVIGATION
Functional destinations:
Dashboard
Scan & Select
Current Run
Incremental Sync
Recovery
Problems
Verification
Logs
Settings

The exact visual control can be a left rail, top tab system, or another tested pattern.

The semantic destinations are required even if final presentation changes.

8. DASHBOARD
Show:
- app version;
- archive contract version;
- selected local destination;
- directory permission/readiness;
- archive identity;
- last successful backup;
- last run result;
- last verification result;
- unresolved Problems count;
- unresolved HTTP 500 count;
- resumable run availability;
- accepted conversation count;
- Project count;
- attachment count;
- Project Source count;
- current compliance/acquisition capability mode.

During an active run, the Dashboard may project live summary KPIs.

9. SCAN CONTROL
Scope toggles:
General
Projects
Starred
Archived

Library is disabled.

The scan screen shows phase:
preparing
listing General
listing Starred
listing Archived
listing Projects
listing Project conversations
probing Project Sources
reconciling inventory
complete

Show discovered counts as they grow.

10. SEARCH AND FILTERING
Required filtering:
- text/fuzzy search;
- General vs Project;
- Project;
- Starred;
- Archived;
- From date;
- To date;
- current problem/failure state where useful;
- previous-run failure set.

Search should include relevant titles and Project names.

Attachment and Project Source visibility should support understanding why a conversation/project consumes storage.

11. SELECTION
Support:
- Select all visible;
- Clear visible;
- select individual conversation;
- select Project group;
- select General group;
- select previous failures;
- select available Project Sources;
- clear Sources.

Attachment selection defaults to inheriting its parent conversation selection unless a future explicit requirement changes it.

12. COUNT SEMANTICS
Every selection view distinguishes:
- total discovered;
- total filtered;
- selected;
- excluded;
- unavailable/probe failed;
- Project Sources selected;
- attachments associated.

No ambiguous "2,000 complete" count may mix attempted and successful items.

13. FULL EXPORT PRE-RUN REVIEW
Before execution, display:
- destination;
- scopes;
- selected conversations;
- selected Project Sources;
- estimated known attachment count;
- output formats;
- scheduler settings;
- timeout/retry settings;
- verification policy;
- free-space/readiness when available.

14. CURRENT RUN OVERVIEW
Show:
Run ID
Mode
Start time
Elapsed
Selected
Succeeded
Failed
Skipped
Unavailable
Retry waiting
Blocked
Verification status
Logger health

The run screen keeps acquisition and processing separate.

15. ACQUISITION LANE
Show:
- scheduler state;
- request class;
- current conversation title;
- conversation ID;
- Project name;
- attempt number;
- HTTP status;
- elapsed request time;
- next retry time;
- retry countdown;
- current jitter delay before next request;
- global cooldown;
- acquisition success/failure counts;
- deferred count.

16. PROCESSING LANE
Show:
- current conversation;
- phase such as validate, normalize, Markdown, DOCX, hash, attachment, commit;
- queue count;
- queue bytes;
- processing success;
- processing failure;
- average processing time;
- worker concurrency.

17. FILESYSTEM/TRANSACTION PANE
Show:
- destination permission;
- current relative path;
- current transaction ID;
- transaction phase;
- last durable commit;
- bytes written;
- hash progress where meaningful;
- verifier status.

18. VISIBLE LIVE LOG
The detailed log is part of the product.

It is visible directly during execution and available in a dedicated Logs view.

Features:
- auto-scroll toggle;
- pause log rendering without pausing the run;
- level filter;
- category filter;
- conversation filter;
- Project filter;
- lane filter;
- text search;
- copy event;
- copy troubleshooting summary;
- jump from error card to correlated log events;
- resize log pane.

Log events display both a human-readable message and stable machine event type.

19. PROBLEMS VIEW
Persistent categories:
- conversation HTTP 500/5xx;
- attachment failure;
- Project Source failure;
- protected/rejected candidate;
- filesystem issue;
- integrity failure;
- conversion verification failure;
- archive verification failure;
- externally added unverified content.

Problem cards provide identity and next action.

20. HTTP 500 PROBLEM CARD
Display:
- conversation title;
- conversation ID;
- Project/General classification;
- Project name;
- first seen;
- last seen;
- attempts current run;
- cumulative attempts;
- last status;
- last error;
- current retry state;
- archive status;
- manual recovery state.

Actions:
- copy conversation ID;
- copy title;
- Retry now when safe;
- leave for later;
- mark user-reviewed where supported.

Troubleshooting help may mention the user's empirical official-mobile-app recovery observation, clearly labeled as an observation, not a guarantee.

21. SETTINGS
All settings are visible and persistent.

Groups:

Acquisition
- scan scopes;
- request spacing;
- jitter range;
- request concurrency;
- retry counts;
- late retry rounds;
- long timeout values;
- 429 cooldown behavior if configurable.

Processing
- processing concurrency;
- buffer items;
- buffer bytes;
- attachment handling;
- Project Source handling.

Outputs
- raw JSON mandatory;
- normalized JSON;
- Markdown;
- DOCX.

Archive
- path budget/profile;
- rejected candidate retention;
- verification after run;
- hashing/integrity level.

Logging
- required forensic logging baseline;
- verbosity above baseline;
- live-log display/filter preferences;
- privacy-safe diagnostic options.

UI
- density;
- foreground sizing preference if offered;
- log pane size;
- auto-scroll;
- reduced motion.

22. SETTINGS PERSISTENCE
A changed setting remains changed after:
- ChatGPT navigation;
- userscript reinjection;
- browser tab reload;
- later Backup Manager opening.

Each value displayed after reload must be the effective runtime value.

23. PAUSE
Pause stops new acquisition scheduling.

The UI explicitly states whether current local processing continues while acquisition is paused.

Pause is not Cancel.

24. SKIP
Skip applies to a clearly identified current item.

The UI records the item as user-skipped for the run.

An already in-flight response cannot silently change the final user-skip state.

25. CANCEL
Cancel requires confirmation during an active run.

The confirmation explains:
- committed files remain;
- unfinished work becomes resumable/recoverable;
- no automatic resume occurs.

26. RETRY
Retry Failed is user-initiated.

The UI shows exactly which objects are eligible.

Historical attempts remain visible.

27. INCREMENTAL SYNC PLAN
Before Sync executes, show classes:
new
unchanged
updated candidate
repair needed
remote older
remote missing retained
protected
external modification
verification needed

The user should be able to understand why remote requests are needed.

28. CURRENT THREAD
Current Thread is a fast action but not a reduced-quality export.

It uses the same archive contract and outputs.

The UI identifies:
- current title;
- conversation ID;
- Project context;
- destination;
- attachment/Source implications;
- final verification.

29. RECOVERY AND MANUAL RESUME
If a resumable run exists, show:
- prior run ID;
- mode;
- last activity;
- completed/failed/pending counts;
- destination;
- current archive health;
- Resume button.

Never auto-start Resume.

30. VERIFY EXISTING ARCHIVE
Verification runs without requiring remote acquisition.

Show:
- records checked;
- files checked;
- hashes checked;
- conversion checks;
- pass/warn/fail;
- orphan/missing files;
- catalog mismatches;
- unresolved transactions.

31. COMPLETION
Possible top-level results include:
Verified complete
Complete with permitted skips/unavailable items
Partial
Cancelled
Failed
Verification failed

The headline comes from canonical outcome evaluation, not a finished loop.

32. EXTERNAL-HARNESS RECONCILIATION
When another conforming tool updates the archive:
- detect changed archive revision;
- validate changed records;
- show producer/provenance only as audit metadata;
- treat successfully verified accepted content as ordinary accepted archive data.

Invalid changes appear as problems, not as automatically accepted truth.

33. ACCESSIBILITY
Required:
- keyboard navigation;
- visible focus;
- accessible launcher label;
- semantic menu/dialog behavior;
- major-state screen-reader announcements without event flooding;
- reduced motion;
- sufficient contrast;
- no color-only meaning.

34. RESPONSIVE VIEWPORTS
At minimum qualify:
1920x1080
1600x900
1440x900
1366x768
1280x720
1024x768

At each size verify:
- no clipped primary actions;
- logs remain usable;
- selection tables/lists remain usable;
- settings remain readable;
- completion cards remain readable;
- foreground manager still uses available space efficiently.

35. NON-GOALS
- minimalist light UI;
- oversized persistent Bulk Export button;
- automatic Resume;
- Library backup;
- Google Drive/OAuth runtime controls;
- hidden logs;
- generic unexplained "working" states;
- source-code-only UI validation;
- branch-annex output in the current baseline.

36. LOCAL TERMINOLOGY REGISTRY
Foreground Manager: the large main Backup Manager UI occupying most of the viewport.
Compact Launcher: the small icon-only ChatGPT sidebar entry point.
Current Run: the active execution view containing operational lanes and logs.
Problem Registry: durable issue surface preserved across runs.
Effective Setting: the value actually consumed by runtime after defaults, migration, and user override.
Visible Live Log: the UI projection of forensic events generated by runtime.

37. UI ACCEPTANCE
The UI passes only when a human can answer the operational questions in R4 without opening browser developer tools and when Suite A/B prove that every displayed state corresponds to actual canonical runtime state.


38. ECOSYSTEM-RESEARCH PRODUCT AND UX ADDENDUM - 2026-10-03

38.1 Official Export / Manual Import
Add a first-class Import workflow alongside Full Export, Incremental Sync, Current Thread, Recovery and Verify Archive.

Supported initial import source:
- user-supplied official OpenAI export conversation data, including conversations.json when present.

The Import workflow:
1. choose/source the local export input;
2. inspect and identify source type/version;
3. preview discoverable conversations/projects/assets;
4. show source completeness/trust classification;
5. allow scope selection when possible;
6. run through the canonical normalization/archive transaction engine;
7. independently verify;
8. show accepted/partial/rejected outcomes and problems.

Manual/external recovery remains available for content that cannot be acquired through a structured source. Its provenance and completeness state must be more visible than a normal structured-complete import.

38.2 Source status in the UI
The manager must make source quality visible.

For any selected/running/completed object the UI can expose:
- source type;
- completeness classification;
- raw/structured availability;
- fallback/manual recovery status;
- unresolved citations/assets;
- verification status.

A green output/file badge never implies source completeness by itself.

38.3 Optional Redacted Share Copy
Add an optional derived action:
Create Share Copy.

It is separate from backup/verification.
The UI must:
- explain that canonical archive content will not be changed;
- show redaction count/report;
- warn that pattern-based redaction cannot guarantee removal of every private fact;
- provide a review/open action before sharing.

38.4 Optional Offline Archive Reader
Add an optional archive utility:
Build/Open Offline Reader.

Reader UX may provide:
- full-text search;
- Project grouping;
- content-type filters;
- long-conversation outline;
- message jump navigation;
- attachment/image indicators;
- citation/source panels;
- optional branch timeline;
- print/PDF convenience.

Reader language must clearly identify it as a derived browsing surface, not the archive verifier or evidence authority.

38.5 Rich-content visibility
Conversation detail/progress/problem surfaces must distinguish supported rich content rather than collapsing everything into generic text:
- attachments;
- images/media;
- citations/sources;
- Deep Research;
- Canvas/Text Docs/artifacts;
- tool/execution content;
- provider-exposed reasoning summaries where source-preserved.

Selection and output settings may control whether optional auxiliary content appears in human-readable projections, but raw/normalized preservation follows the archive contract.

38.6 Output profiles
Required outputs are Raw Conversation.json, Normalized Conversation.json, Conversation.md, Conversation.docx, and Conversation - Full Fidelity.md.

Human-readable renderer options may include:
- canonical readable profile;
- full-fidelity auxiliary-content profile;
- Markdown frontmatter/TOC/citation style;
- DOCX presentation options that do not change content identity.

Settings remain explicit, persistent, reloadable and behavior-tested under the existing settings-integrity contract.

38.7 Long-conversation safety messaging
If the only available source is a DOM fallback or partial manual capture, the UI must say so.
No “Export complete” or equivalent success language may imply a complete account/conversation archive when only the rendered subset was available.

38.8 Explicit non-features after ecosystem survey
Do not add to the baseline UI:
- scheduled automatic remote backups;
- automatic remote resume after restart;
- WebDAV/cloud sync;
- prompt library/queue;
- multi-provider selection;
- training-dataset export formats;
- general-purpose knowledge-manager tagging.

Those remain rejected or deferred research items unless separately promoted through the governed decision and requirement process.

39. SECOND-PASS PRODUCT / UX DELTAS - 2026-10-03

39.1 Compatibility / Troubleshooting Bundle
Add an optional diagnostics action in the Problems/Diagnostics area:
Generate Compatibility Bundle.

Before generation, the UI explains:
- it is a sanitized support artifact, not the full forensic log;
- it excludes conversation content and high-risk identifiers;
- the user should still review it before sharing.

The generated bundle shows a human-readable summary of:
- application/contract/schema versions;
- coarse browser and userscript-manager environment;
- enabled capability classes;
- affected operation/error categories;
- pagination termination reason where relevant;
- verifier/logger health;
- safe aggregate counts.

39.2 Multi-axis result summary
Final run and per-object result UI must distinguish at least:
- Source;
- Conversation/content;
- Assets;
- Required outputs;
- Verification;
- Logging/forensics.

This supports outcomes such as:
Conversation content complete / Assets partial
without labeling the entire object simply success or failure.

39.3 Large package volumes
If split-volume packaging is enabled, the package UI displays:
- number of parts;
- current part;
- declared part-size policy;
- complete/partial/stopped volume-set state;
- index file;
- local merge/reassembly instructions.

This is a derived packaging workflow. Canonical archive success is shown separately.

40. OPERATOR UX FOR ARCHIVE INDEX, INCREMENTS, OUTPUT PROFILES, AND SEMANTIC WORK

40.1 Output profile visibility
The output/settings UI exposes the required standard and Full Fidelity human-readable representations:
- Conversation.md
- Conversation.docx
- Conversation - Full Fidelity.md
plus Raw Conversation.json and Normalized Conversation.json.

The UI explains:
- standard = complete human-readable canonical-path conversation with meaningful rich content and timestamps;
- Full Fidelity = standard plus source-exposed tool/execution/search/reasoning/activity/system/unknown semantic events.

There is no prompt-text truncation option.

40.2 Prompt Index behavior
The UI/documentation describes that Prompt Index entries contain the complete user prompt verbatim, regardless of length.

Any preview shown inside the application for browsing may be compact, but generated Markdown/DOCX Prompt Indexes are never previews and never truncated.

40.3 Archive Index health
Dashboard/Archive Health exposes:
- SQLite schema/contract version;
- database open/verification state;
- last successful index reconciliation;
- conversation/project/index counts;
- current accepted revisions;
- semantic work totals;
- semantic lag totals;
- unresolved index/verification issues;
- last durable run report.

40.4 Per-conversation revision state
Conversation detail/row may expose:
- accepted revision number;
- increment count;
- sync-check count;
- last checked;
- last changed;
- repair count;
- rejected candidate count;
- current raw/normalized/output verification state;
- source/content/asset completeness;
- latest semantic revision;
- semantic lag in increments.

40.5 Semantic work queue UX
The product may expose the deterministic semantic work queue as a read-only operator surface:
- current;
- missing/pending;
- lagging;
- failed/blocked;
- historical/superseded.

The browser product does not invent R0-R4. It only reports deterministic work state produced by comparison of accepted revisions and accepted semantic rows.

40.6 Collision UX
A true path collision presents:
- requested destination;
- occupying object/path;
- intended new object identity/title;
- safe choices available;
- ten-second countdown.

If unanswered, UI continues with the deterministic next Version N path.

Final Results always includes:
- collision count;
- manually resolved count;
- automatically versioned count;
- exact resulting paths;
- persisted report locator.

40.7 Detailed operational visibility
The application remains intentionally information-rich.

The live log/monitor area is visible without requiring developer tools and can show:
- acquisition;
- waiting;
- retry/cooldown;
- candidate comparison;
- staging;
- rendering;
- verification;
- SQLite/index transaction;
- collision;
- semantic work-cue generation;
- problem/HTTP 500;
- completion classification.

UI may offer filters, but it must not hide the underlying operational state needed to understand what the run is doing.

40.8 Persistent run history
Runs/Results provides access to persistent execution reports after process/UI restart.

A historical run remains inspectable for:
- mode/scope;
- counters;
- failures;
- retry outcomes;
- increments accepted;
- candidate rejections;
- collisions;
- files/outputs;
- verifier/logger health;
- index commit status;
- forensic-log location.

40.9 Optional package UX
ZIP/package generation is an explicit post/archive action and is off by default.

Do not imply that a normal backup requires packaging.

User can request portable package for:
- conversation;
- Project;
- selection;
- whole archive.

Large-package split-volume state is shown separately from canonical archive completion.

40.10 Offline Reader v1 UX
Offline Reader v1 is read-only and optimized for archive consumption:
- Projects/General navigation;
- full-text search;
- Prompt Index;
- Exchange/Message jumps;
- standard/Full Fidelity switch;
- code/tables/math/citations/Deep Research;
- attachments;
- alternate branch inspection;
- raw/source-file open actions;
- print/export convenience.

No canonical edit/delete/sync controls exist in Reader v1.

40.11 Self-describing archive UX
Destination/archive setup can show whether required Archive System bootstrap documents, SQLite schema, Source Register, and machine schemas are present/current.

Missing mandatory bootstrap artifacts produce Repair/Migration state rather than a false healthy archive indicator.

40.12 Revision-retention and derivative-refresh visibility
The product treats conversation revision history separately from current readable outputs.
- The archive retains up to the latest three accepted complete Raw Conversation JSON revisions per conversation; the current Raw remains at the conversation-folder root and retained prior accepted revisions live under the same folder in Revisions/Revision <NNNN>/.
- When a new Raw revision is accepted, current Normalized JSON, the reading copies and Full Fidelity Markdown are regenerated from that revision and replace the previous current derivatives only after verification.
- Per-conversation details may show current accepted revision, retained Raw revision count, oldest/newest retained revision, semantic lag, and the local Revisions/ location.
- The UI does not imply that historical Markdown/DOCX copies are retained when only historical Raw revisions are preserved.

40.13 Attachment revision semantics in the UI
Attachments are shown as identity-bearing immutable source objects, not versioned conversation derivatives.
The UI may show provider attachment ID, original filename, archive path, hash, present/missing/failed/verified state, and relationships. Same-name attachments with different IDs are distinct. A hash/byte mismatch for the same provider ID is surfaced as an integrity problem, not as a new attachment version.


