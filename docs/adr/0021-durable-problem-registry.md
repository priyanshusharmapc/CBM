# ADR-0021: Durable cross-run problem and HTTP-5xx history

Status: Accepted

## Context

T020 implements REQ-REC-001 through REQ-REC-004.

Problem state is operational evidence, not an ephemeral UI alert. A conversation that repeatedly returns HTTP 5xx must remain discoverable across runs and reloads, and later recovery must not erase the fact that the failures happened.

The T011 SQLite schema already contains a canonical problems table with current state, first/last seen timestamps, occurrence count, retry eligibility, optional run/conversation foreign keys, and detail_json. T020 therefore adds deterministic behavior over that existing table rather than introducing a schema migration.

The product requirements also preserve one user-observed recovery clue: an interaction through the official mobile app was empirically observed to make a later message readable in at least one case. This observation may be useful troubleshooting context, but it is not protocol authority and must not become a basis for private-protocol emulation or spoofing.

## Decision

### Deterministic problem identity

For conversation-bound problems, T020 derives one stable problem identity from problem category plus canonical source conversation ID.

Repeated observations of the same conversation/category update that durable record and append immutable occurrence evidence instead of replacing history.

### Current row versus append-only detail

The existing problems row remains the queryable current state:

- category;
- severity;
- OPEN / RETRY_WAIT / DEFERRED / BLOCKED / RECOVERED / USER_REVIEWED state;
- first occurrence timestamp;
- last occurrence timestamp;
- occurrence count;
- retry eligibility;
- optional current linked run/conversation foreign keys.

The versioned detail_json payload stores:

- source conversation ID and title;
- General/Project classification;
- Project ID/name when known;
- current archive relative path when known;
- every occurrence with timestamp, source run ID, per-run attempt number, HTTP status, error/retry evidence, and context snapshot;
- distinct affected run IDs;
- cumulative observed attempts;
- append-only recovery events;
- recovery source/method/evidence/path/notes;
- empirical hypotheses.

### Source identity survives missing canonical foreign-key rows

A problem may be observed before its conversation is accepted into the canonical archive or before a referenced run exists in SQLite.

T020 therefore stores source run/conversation identity in detail_json regardless of whether the optional problems.run_id / problems.conversation_id foreign-key links can be populated.

If canonical rows exist, the foreign-key columns link to them. If they do not exist, those columns remain null without losing source identity or history.

If a linked run is later removed and the foreign key becomes null, the append-only detail still preserves the original affected run ID.

### Recovery

Recovery requires an existing durable problem history.

A recovery event appends:

- recovery timestamp;
- source run ID;
- recovery method;
- source type/ref;
- verification/evidence IDs;
- resulting archive path;
- notes.

The current state becomes RECOVERED and retry eligibility becomes false.

Recovery does not change first/last failure occurrence timestamps and does not remove or rewrite prior HTTP 5xx occurrences.

If a later failure occurs, the current state reopens while every prior recovery event remains intact.

### Mobile recovery observation

The official-mobile-app recovery clue is stored only through a fixed empirical-hypothesis record:

- authority = empirical-hypothesis-only;
- mobileSpoofingAllowed = false;
- privateProtocolEmulationAllowed = false;
- sourceCompletenessUpgradeAllowed = false.

Recording the hypothesis does not alter problem state, occurrence count, accepted archive state, source trust, or completeness.

### Transactionality

Every occurrence, recovery, and hypothesis update is wrapped in a SQLite savepoint.

A mutation either leaves one valid current row plus its complete updated history or rolls back without partially replacing detail_json.

## Consequences

- HTTP 5xx history survives browser/process reload through the canonical SQLite file;
- recovery can improve current operator state without erasing forensic evidence;
- a later recurrence reopens the current problem without losing prior recovery provenance;
- source IDs remain durable even before canonical archive rows exist;
- Project/title/path context remains available to later UI work;
- mobile troubleshooting evidence stays visibly non-authoritative;
- no schema migration is required.

## Boundaries

T020 does not:

- implement HTTP retry scheduling or backoff;
- perform provider requests;
- spoof mobile clients;
- emulate private provider protocols;
- classify source completeness;
- accept/reject conversation candidates;
- render the future Problems UI;
- create forensic log files, owned by later logging work.

## Validation

Qualification proves:

- multiple HTTP 5xx occurrences across different run IDs survive SQLite export/reload;
- first/last occurrence, per-run attempt number, cumulative count, Project/title/path context, HTTP/error/retry evidence, and affected run IDs survive reload;
- recovery survives a second reload while preserving all prior failures;
- a later 5xx reopens the problem without deleting recovery history;
- problems can be created before canonical run/conversation rows exist;
- optional foreign-key links populate once matching canonical rows are available and run-link deletion cannot erase source history;
- the mobile recovery observation is persisted only with non-authoritative false policy flags and does not change current state;
- invalid non-5xx status cannot enter the conversation-http-5xx category;
- Archive System machine/human contracts publish the same T020 boundary.

Live automated/programmatic ChatGPT acquisition remains disabled.
