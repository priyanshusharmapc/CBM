# ADR-0029: Forensic logging core, loss accounting, and logger health

Status: Accepted

## Context

T028 implements REQ-LOG-001 through REQ-LOG-007.

The backup product requires a log that is simultaneously useful to a human operator and strong enough for forensic reconstruction after retries, resumes, partial failures, logger faults, and process interruption. The logger cannot silently discard its own failures, collapse retries into one mutable record, or claim a clean final run when event persistence/index/flush evidence is incomplete.

The canonical archive already has a user-visible `_logs/` root and the T011 `runs` table already has `summary_relpath` and `forensic_manifest_relpath`. T028 therefore should not create a competing browser-private or SQLite event database.

## Decision

### Archive-visible run log layout

Each run owns:

- `_logs/<run-id>/Run Summary.md`;
- `_logs/<run-id>/run-manifest.json`;
- `_logs/<run-id>/events-0001.ndjson`;
- later contiguous event segments as required.

The default event segment limit is 64 MiB.

`Run Summary.md` is the concise human-facing front. It begins with important run outcome, logger health, durable/indexed event counts, segment count, immutable attempt count, known loss/truncation, and integrity continuity.

The summary is a projection of the structured evidence, not an independent source of truth.

### Structured event semantics

Every persisted event records:

- schema version;
- run identity;
- attempt identity and immutable attempt number;
- total run-level capture sequence;
- lifecycle category and event type;
- severity;
- source occurrence time;
- capture time;
- persistence time;
- optional message;
- JSON-compatible structured data.

The lifecycle category set is:

- run;
- UI;
- API;
- acquisition;
- processing;
- filesystem;
- catalog;
- verification;
- error;
- logger.

Capture sequence is assigned before asynchronous persistence. If persistence later fails, the sequence is not renumbered. The durable stream therefore preserves the evidence gap.

### Segment evidence and continuity

Each segment is indexed by:

- contiguous part number;
- path;
- byte size;
- SHA-256;
- event count;
- first/last sequence;
- continuity SHA-256 chained from the prior segment evidence.

`run-manifest.json` stores the ordered segment index and final continuity digest.

Segments use safe-replace persistence. Appending rewrites the current bounded segment through staged/previous evidence rather than mutating the accepted file in place without recovery evidence.

### Logger health and loss accounting

Logger health is:

- HEALTHY;
- DEGRADED;
- FAILED.

Explicit loss counters cover:

- pre-initialization loss;
- oversized-event truncation;
- event persistence loss;
- manifest/index persistence loss;
- final flush loss.

A recoverable evidence problem degrades health. Irreconcilable final evidence loss fails the logger.

A run's business outcome cannot hide logger degradation/failure.

### Oversized events

An event that exceeds the configured per-event byte bound is replaced with an explicit `logger.event-truncated` event carrying the original category/type and byte-size evidence. The truncation counter increments.

This preserves the sequence as durable evidence while disclosing that the original payload did not fit.

### Attempt lineage and resume

Attempts are append-only within one run manifest.

A new retry/resume appends:

- attempt ID;
- attempt number;
- reason;
- started-at time;
- first assigned sequence.

Earlier attempt records are never rewritten.

Opening a new attempt scans durable segments and reconciles stale segment/index/count/continuity evidence before accepting new work.

### Quiescent finalization

Finalization:

1. stops accepting new events;
2. waits for all already-captured events to settle;
3. rescans durable segments;
4. reconciles last assigned sequence against durable count and explicit persistence-loss gaps;
5. reconciles durable/indexed counts;
6. reconciles segment hashes/ranges and integrity continuity;
7. writes the human summary;
8. writes the final manifest;
9. independently re-verifies the complete run log.

The final manifest records quiescent flush evidence and each reconciliation boolean.

### T011 run binding

T028 writes only the canonical summary/manifest relative paths into the existing T011 `runs` row. Detailed events remain archive-visible NDJSON evidence. T028 does not create a second substantive SQLite event authority.

### Privacy boundary

T028 exposes a payload transformation hook before persistence.

T029 owns privacy/redaction rules. T028 does not pre-implement those rules, but it ensures T029 can transform message/data before the event becomes durable.

## Consequences

- occurrence time and persistence time remain distinct;
- asynchronous persistence cannot destroy capture ordering;
- logger loss is measurable and visible;
- retries/resumes remain forensic lineage rather than mutable history;
- manifest drift can be detected and repaired from durable segments;
- segment hashes/ranges and continuity make cross-segment tampering/corruption visible;
- final completion cannot claim a reconciled logger when final evidence is missing;
- future UI work can stream ordered archive-visible events without depending on browser-private storage.

## Fault-injection validation

T028 qualification covers:

- pre-init loss;
- oversized-event truncation;
- partial segment write failure;
- safe-replace residue recovery;
- manifest/index persistence failure;
- restart/reconciliation from durable segments;
- immutable attempt history across pause/resume;
- bounded segment rotation with SHA/range/continuity evidence;
- final summary/flush failure;
- quiescent finalization while events are already pending;
- post-final event rejection;
- T011 run artifact binding;
- T029 payload-transform hook availability.

Live automated/programmatic acquisition remains implementation-blocked under T026.
