# ADR-0009: Revision, increment, repair, and rejection ledger accounting

Status: Accepted

## Context

T007 implements REQ-DATA-011 and REQ-DATA-012 on top of the T011 canonical SQLite Archive Index and T006 per-conversation promotion model.

The product requires durable evidence for accepted changed revisions, accepted repairs, rejected candidates, and unchanged observations while keeping five metrics semantically distinct:

- `sync_check_count`
- accepted revision number
- `increment_count`
- `repair_count`
- `rejected_candidate_count`

An unchanged observation must never masquerade as an accepted revision or increment. Historical accepted-revision evidence must remain reconstructable even when T008 later prunes aged-out Raw files.

## Decision

Use the existing schema rather than creating a parallel ledger database or changing schema version.

Accepted changed revisions use:

- `conversation_revisions` as the durable accepted revision ledger;
- `transactions` as the accepted per-conversation commit identity/state;
- `change_ledger` as the explicit previous/current change evidence;
- `run_items` for per-run outcome classification;
- conversation counters for current aggregate metrics.

Each accepted increment or repair records previous/current Raw hashes, previous/current structural counts, observed/accepted timestamps, run identity, deterministic comparison classification, reason, completeness state, and post-event metric values in `change_ledger.details_json`. The accepted row is tied to a transaction recorded as `COMMITTED` in the candidate SQLite image. Because the candidate index is not canonical until T006 promotes it, a failed or rolled-back physical promotion does not publish false committed ledger state.

Accepted valid repairs advance both the accepted revision/increment count and the independent repair count.

Unchanged checks update only `last_checked_at`, `sync_check_count`, and the run-item outcome. They do not create a new revision, transaction, or change-ledger row.

Rejected candidates keep accepted revision state unchanged. They advance `sync_check_count` and `rejected_candidate_count`, set the run-item outcome to rejected, and store reconstructable accepted/candidate hashes, structural counts, run identity, classification, rejection reason, completeness state, timestamp, and resulting metrics in the existing durable `problems.detail_json` surface with category `REJECTED_CANDIDATE`.

The module exposes readback functions for accepted and rejected evidence so normal SQLite export/reload can be tested directly.

## Boundaries

T007 does not:

- decide candidate classification or anti-downgrade safety, owned by T018;
- acquire provider data;
- prune or move accepted Raw history, owned by T008;
- implement concrete cross-process locking, owned by T052;
- derive R0-R4 semantics;
- enable live automated/programmatic ChatGPT acquisition.

Higher orchestration remains responsible for exporting/staging the mutated canonical SQLite image through the established T011/T056/T006 persistence path.

## Consequences

- unchanged observations are auditable without inflating accepted history;
- accepted repairs remain distinguishable from ordinary accepted increments;
- rejection evidence remains durable without becoming accepted revision history;
- T008 can prune old Raw bytes while retaining revision ledger metadata;
- no new editable authority or schema migration is introduced.

## Validation

T007 tests must prove:

- unchanged checks increment only the observation metric;
- accepted changed revisions increment accepted revision and increment metrics;
- accepted repairs additionally increment the repair metric;
- rejected candidates increment only observation/rejection metrics and leave accepted revision state unchanged;
- accepted evidence is tied to a COMMITTED transaction and reconstructable ledger row;
- rejected evidence is reconstructable;
- SQLite export/reload preserves both accepted and rejected evidence;
- strict typecheck, full tests, deterministic builds, and scaffold/no-network verification continue to pass.

Live automated/programmatic ChatGPT acquisition remains disabled.
