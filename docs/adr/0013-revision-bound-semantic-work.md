# ADR-0013: Revision-bound R0-R4 semantic work state

Status: Accepted

## Context

T012 implements REQ-SEM-001 through REQ-SEM-007 on top of the T011 canonical SQLite Archive Index.

The deterministic archive and semantic projection have different owners. Accepted archive state, identity, paths, hashes, completeness, verification, run state, collisions, transactions, and revision safety remain deterministic authority. An authorized harness or LLM may derive R0-R4, but its work must be bound to one exact accepted conversation revision and source fingerprint and must never become a route for mutating deterministic archive truth.

The T011 schema already reserved `semantic_records`, `semantic_work_queue`, and `semantic_provenance`, so T012 requires behavior and validation rather than a schema-version migration.

## Decision

### Semantic slots

Every accepted conversation revision exposes one semantic-work queue slot.

- deterministic rebuild materializes missing slots as `MISSING` without inventing R0-R4;
- a newly accepted changed revision creates/advances its slot to `PENDING`;
- an authorized semantic producer may claim work as `CLAIMED`;
- CLAIMED work carries a bounded lease; an unexpired competing claim blocks takeover, while an expired claim is reclaimable at a host-observed time;
- semantic mutation requires the same producer to hold the active claim, and the host-observed write time must still fall before lease expiry;
- a verified exact-source semantic write for the current accepted revision becomes `CURRENT`;
- semantic rows that were current for older accepted revisions become `STALE` historical projections;
- failures remain visible as `FAILED` or `BLOCKED`.

`LAGGING` is not an additional stored queue state because the canonical data model fixes the stored state set. It is a deterministic read projection when the current accepted revision is newer than the latest accepted revision with semantic derivation. `semantic_lag_increments` equals that accepted-revision difference.

### Source binding

A semantic write is accepted only when:

- semantic schema version is supported;
- target conversation and accepted revision exist;
- supplied source fingerprint exactly equals the accepted revision fingerprint;
- producer identity is present and matches the active semantic claim owner;
- methodology/source provenance is present;
- generated and verified timestamps are present in chronological order after claim acquisition;
- host-observed claim/write timestamps prove the claim has not expired;
- the semantic envelope contains only allocated semantic fields;
- R0-R4 payload satisfies the semantic schema;
- post-write readback proves stored revision/hash/fingerprint/state.

The Raw hash used in `semantic_records` is read from the accepted revision. The semantic producer cannot provide or override it.

### Deterministic field protection

The executable API accepts only the semantic envelope:

- schema version;
- conversation identity;
- accepted revision;
- source fingerprint;
- producer;
- semantic provenance;
- R0-R4 levels.

Known deterministic fields supplied as extra semantic-write properties are rejected explicitly. Any other undeclared property is rejected as invalid input.

### Provenance

A successful semantic write stores both:

- the semantic producer identity; and
- the derivation/source provenance supplied by the authorized harness.

Semantic records carry methodology, model identity when present, generated/verified timestamps, source Raw hash, and source fingerprint.

### Semantic revisions

Each accepted conversation revision may have more than one semantic revision. A later verified semantic write creates the next monotonically increasing `semantic_revision`; the previous semantic derivation is retained as `STALE`. No semantic history is overwritten.

### Deterministic rebuild

A deterministic rebuild still refuses to erase semantic history. It may rebuild when no semantic records/provenance exist and the only semantic queue rows are reconstructable `MISSING` or `PENDING` work cues. The rebuild then recreates `MISSING` slots from accepted conversation revisions.

## Consequences

- accepted deterministic archive promotion never waits for R0-R4;
- initial/no-semantic revisions are visible without fake semantic rows;
- current, missing/pending, lagging, failed/blocked, and historical/superseded states can be projected deterministically;
- stale-fingerprint writes fail before semantic history is mutated;
- older semantic rows remain retrievable after later accepted revisions;
- semantic failure does not downgrade accepted archive state;
- T013 can build external-harness interoperability on one guarded semantic API rather than direct unrestricted table writes.

## Boundaries

T012 does not:

- invoke an LLM or invent R0-R4;
- implement external harness transport or permissions, owned by T013;
- implement operator UI, owned by T045;
- implement cross-tab/process archive writer locking, owned by T052;
- modify deterministic archive acceptance rules;
- enable live automated/programmatic ChatGPT acquisition.

## Validation

T012 qualification proves:

- deterministic rebuild exposes `MISSING` slots;
- accepted changed revisions automatically queue `PENDING` work;
- exact-fingerprint claimed work can become `CURRENT`;
- stale fingerprints fail before any semantic row is written;
- deterministic-field mutation attempts are rejected;
- producer/methodology/source provenance is durable;
- a newer accepted revision makes prior semantics historical and exposes measurable lag;
- re-derivation preserves earlier semantic revisions;
- `FAILED` and `BLOCKED` states remain visible without changing accepted conversation state;
- fresh-harness artifacts expose the same source-binding and write-guard semantics;
- strict typecheck, full tests, deterministic build, and scaffold/no-network verification remain green.

Live automated/programmatic ChatGPT acquisition remains disabled.
