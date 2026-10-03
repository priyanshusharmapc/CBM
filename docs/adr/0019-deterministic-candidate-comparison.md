# ADR-0019: Deterministic incremental comparison and anti-downgrade

Status: Accepted

## Context

T018 implements REQ-ARCH-007, REQ-ARCH-008, REQ-INGEST-004, REQ-INGEST-009, and REQ-INGEST-010.

The accepted revision is an information lower bound. Incremental discovery may use timestamps, cursors, pagination metadata, or producer hints to avoid unnecessary work, but those hints cannot prove that a candidate is equivalent or safe to replace accepted state.

Source trust/completeness is already assigned by T017. Transaction promotion is owned by T006 and revision/rejection accounting is owned by T007. T018 therefore owns deterministic accepted-versus-candidate comparison only.

No LLM semantic judgment may participate in replacement safety.

## Decision

### Candidate classes

Every accepted-versus-candidate comparison produces exactly one class:

- `identical`;
- `strict-continuation`;
- `safe-enrichment`;
- `valid-repair`;
- `stale-truncated`;
- `wrong-identity`;
- `divergent`;
- `uncertain`.

Only `strict-continuation`, `safe-enrichment`, and `valid-repair` are replacement-eligible.

`identical` is a deterministic skip and creates no accepted revision.

All other classes preserve the current accepted state.

### Deterministic evidence

Comparison evidence includes:

- canonical conversation identity;
- Raw SHA-256;
- source fingerprint;
- Normalized SHA-256;
- accepted and candidate message identities;
- normalized typed-block structure;
- accepted and candidate asset relationships;
- structural counts;
- T017 source trust/completeness;
- explicit discovery/termination evidence.

The result records that deterministic evidence only was used and that LLM judgment was not used.

### Identical

A candidate is identical only when canonical identity plus deterministic Raw/Normalized hash/fingerprint evidence, title metadata, and asset projection agree.

Producer identity or observation timestamp is not acceptance authority.

An identical candidate is skipped without creating a revision.

### Strict continuation

Strict continuation requires:

- canonical identity equality;
- valid canonical candidate evidence;
- no source-quality downgrade;
- complete enough discovery evidence for acceptance;
- all accepted normalized message/content evidence preserved;
- all accepted asset identities preserved;
- one or more new message identities.

It is an increment candidate, not immediate accepted state. It must still pass the ordinary T006 staged transaction.

### Safe enrichment

Safe enrichment requires all accepted normalized evidence to remain monotonic while deterministic information is added, for example:

- richer provider-exposed metadata;
- additional typed content blocks;
- additional non-message objects;
- additional or newly resolved asset references;
- non-destructive title/metadata enrichment.

Accepted known information cannot disappear or change.

Safe enrichment is an increment candidate.

### Valid repair

Valid repair allows a partial/incomplete accepted representation to improve without changing known accepted evidence.

Known accepted message/content evidence must remain preserved. A repair must objectively reduce a gap or improve source quality, for example:

- unknown provider material becomes typed while known content stays fixed;
- an unresolved accepted asset becomes deterministically resolved;
- a partial/recovery source is replaced by stronger structured evidence without loss.

Valid repair is recorded as a repair, not an ordinary increment.

### Stale/truncated

A candidate is stale/truncated when deterministic evidence shows regression, including:

- accepted messages missing;
- accepted assets missing;
- structural count regression;
- source trust/completeness downgrade.

A newer-looking timestamp cannot override these facts.

### Wrong identity

Canonical conversation identity mismatch is always wrong identity.

No amount of title similarity, timestamp recency, content resemblance, or producer provenance can make a different identity replace the accepted object.

### Divergent

A candidate is divergent when canonical identity matches but accepted known content or accepted asset metadata conflicts with candidate evidence.

Divergent candidates are rejected/preserved for evidence and cannot automatically replace accepted state.

### Uncertain

A candidate is uncertain when safety cannot be deterministically proven, including:

- incomplete pagination/inventory/detail termination evidence;
- failed canonical candidate validation;
- source not eligible under T017;
- changed evidence with no deterministic continuation/enrichment/repair proof.

Uncertain means hold/reject for remediation, never "best guess."

### Timestamps and cursors

Timestamps/cursors may optimize discovery.

They are never sufficient evidence for skip, equivalence, continuation, enrichment, repair, or replacement.

The comparison result explicitly records whether such hints were present and always records that they were not used as safety proof.

### Remote disappearance

Remote disappearance does not delete accepted local data.

A remote-missing observation produces a preserve-local decision and creates no accepted revision.

Deletion would require a separate explicit product requirement and deterministic deletion contract.

### Authority handoff

T018 does not write accepted state.

A safe comparison result authorizes only the next ordinary step:

- strict continuation/safe enrichment -> T006 staged increment path;
- valid repair -> T006 staged repair path;
- identical -> T007 unchanged-check accounting;
- unsafe/uncertain -> T007 rejected-candidate/problem evidence.

T006 remains promotion authority and T007 remains ledger authority.

## Consequences

- newer-looking but truncated sources cannot overwrite accepted data;
- remote disappearance cannot become local deletion;
- skip/equivalence is hash/fingerprint backed rather than timestamp guessed;
- accepted state can improve monotonically through continuation, enrichment, or repair;
- partial/recovery inputs can progress only when T017 and T018 both permit them;
- every comparison class is reproducible from deterministic evidence;
- LLM semantics cannot influence replacement safety.

## Boundaries

T018 does not:

- acquire provider data;
- decide source trust/completeness;
- perform pagination;
- generate current renderers;
- mutate accepted filesystem/index state;
- commit transactions;
- write revision/rejection ledger rows directly;
- perform semantic/LLM comparison.

T019 owns pagination termination evidence. T006 owns transaction promotion. T007 owns durable revision/rejection accounting.

## Validation

T018 qualification proves:

- exact deterministic identity/hash/fingerprint equality -> identical skip;
- accepted-message preserving append -> strict continuation;
- monotonic typed-content/metadata addition -> safe enrichment;
- partial-to-complete unknown-content repair -> valid repair;
- accepted-message loss -> stale/truncated even with newer timestamp;
- source-quality downgrade -> stale/truncated even with new content;
- canonical identity mismatch -> wrong identity;
- accepted known-content mutation -> divergent;
- pagination-incomplete structurally safe-looking candidate -> uncertain;
- unknown lower-quality source cannot replace stronger accepted state;
- unresolved-to-resolved accepted asset -> valid repair;
- remote disappearance preserves local accepted state;
- timestamp/cursor hints are recorded but never used as safety proof;
- Archive System machine/human contracts publish the same policy.

Live automated/programmatic ChatGPT acquisition remains disabled.
