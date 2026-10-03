# ADR-0010: Three-accepted-Raw retention and delayed pruning

Status: Accepted

## Context

T008 implements REQ-DATA-013 and REQ-TEST-020 on top of the T006 per-conversation transaction model and T007 revision ledger.

Each conversation must retain the current accepted complete Raw at the conversation root plus up to two immediately prior accepted complete Raw snapshots. Rejected candidates are not accepted revisions and must remain outside this retention window. Pruning must never remove rollback history before the newest accepted revision has fully closed.

## Decision

The current accepted `Raw Conversation.json` remains at the conversation root.

Before T006 begins destructive promotion for a changed accepted candidate, T008 copies the prior accepted root Raw to:

`Revisions/Revision <NNNN>/Raw Conversation.json`

and writes:

`Revisions/Revision <NNNN>/revision-manifest.json`

The copy is non-overwriting and verified byte-for-byte. An existing snapshot is accepted only when it matches the current accepted base bytes and its manifest matches the same conversation, revision, Raw hash, and deterministic paths. Conflicting retained history fails closed.

If promotion is interrupted after snapshot creation, the snapshot remains even when recovery restores the prior accepted root Raw. This deliberately prefers extra safe history over too little history.

After a transaction is COMMITTED, obsolete T006 replacement `.prev` evidence may be removed. For the Raw artifact, `.prev` is removed only after the retained prior Raw exists and matches the previous bytes. Other current derivative and SQLite `.prev` evidence may be removed after COMMITTED because historical derivatives are not retained by this policy.

Raw pruning is a separate finalization action. It requires:

- transaction state COMMITTED;
- closed deterministic comparison, normalization, required-output generation, independent verification, and completeness evidence;
- durable transaction commit evidence;
- an explicit committed semantic-work cue with evidence.

For candidate revision N, accepted Raw revisions 1 through N-3 are aged out and may have only their Raw bytes removed. This allows interrupted earlier pruning to converge on the next successful finalization while still preferring extra history after a crash.

Revision manifests remain in place after Raw pruning. Canonical SQLite revision-ledger rows are not deleted or rewritten by T008, so hashes and metadata for aged-out revisions remain durable.

`Revisions/Rejected Candidates/` is not inspected or counted by the accepted-Raw retention algorithm.

## Consequences

- revision 4 retains current Raw revision 4 plus prior Raw revisions 2 and 3 after closure;
- revision 5 retains current Raw revision 5 plus prior Raw revisions 3 and 4 after closure;
- interruption before closure may leave revision 1 or other older Raw snapshots temporarily present;
- a later successful finalization may prune accumulated aged-out Raw bytes;
- rejected candidates remain separate;
- physical Raw pruning does not erase ledger history.

## Boundaries

T008 does not:

- decide whether a candidate is safe to accept;
- regenerate deterministic derivatives;
- derive semantic content;
- mutate T007 revision ledger rows;
- implement provider acquisition;
- implement the final cross-process lock.

T012 owns semantic work-state machinery and T018 owns deterministic candidate comparison. The T008 finalizer therefore accepts explicit semantic-work cue evidence from the higher orchestration layer.

## Validation

Qualification covers:

- revision 4 and revision 5 three-revision windows;
- current Raw remaining at the conversation root;
- deterministic `Revisions/Revision <NNNN>/` placement;
- rejected-candidate separation;
- no pruning before COMMITTED plus verification/commit/semantic-cue closure;
- interrupted revision 4 promotion leaving extra safe history instead of premature pruning;
- retained revision manifests after Raw pruning;
- durable SQLite revision-ledger continuity for aged-out Raw revisions;
- strict typecheck, full tests, deterministic build, and scaffold/no-network verification.

Live automated/programmatic ChatGPT acquisition remains disabled.
