# ADR-0008: Per-Conversation Transaction Promotion and Recovery

Status: Accepted

## Context

T006 implements REQ-ARCH-009, REQ-ARCH-017, REQ-COMP-007, REQ-INGEST-008, and REQ-TEST-023 on top of the existing T056 filesystem safe-replace primitives and T011 canonical SQLite image.

The transaction layer must prevent staged candidates from becoming implicitly accepted, must make each conversation an independent commit unit, and must leave deterministic recovery evidence when interruption occurs during promotion.

## Decision

Each conversation receives a durable transaction directory:

`_transactions/<commit-id>/`

The durable transaction manifest moves only through:

`PREPARED -> STAGED -> VERIFIED -> INDEX_STAGED -> PROMOTING -> COMMITTED`

Failure/recovery terminal/control states are `ABORTED` and `RECOVERY_REQUIRED`.

The six mandatory current deterministic artifacts are staged under the transaction directory. The canonical SQLite candidate remains `Index/Archive Index.sqlite.next` through the T056 safe-replace contract.

Preparation requires a positive writer-coordination/base observation before any transaction manifest or staged artifact is created. Promotion requires the same coordination to be positively revalidated and the accepted base to be re-observed. T006 compares base revision, accepted Raw hash, and canonical SQLite hash at both boundaries. T052 will supply the final archive-visible lease/cross-process implementation behind those injected guards.

Before `COMMITTED`, accepted authority remains the prior commit or a deterministic recovery state. Promotion retains `.prev` evidence and verifies target bytes against staged bytes. Commit evidence is written before the manifest becomes `COMMITTED`.

A transaction that is interrupted before promotion is aborted by discarding unaccepted stage evidence. During PROMOTING, T006 uses T056's two-phase replacement API: it first prepares and verifies prior recovery evidence, then durably records that milestone in the transaction manifest, and only then begins destructive target overwrite. If the process dies while creating `.prev` before that milestone, recovery keeps the untouched accepted target and discards the unverified `.prev` residue. If the milestone exists, recovery may trust `.prev` for rollback. An interrupted `PROMOTING` transaction either finishes when every target and SQLite image provably matches staged evidence or restores the prior accepted state from verified retained evidence.

A committed conversation is never rolled back because a later conversation or object fails.

## Consequences

- transaction state is durable and inspectable;
- higher layers must provide deterministic verification evidence before promotion;
- T052 remains responsible for the concrete cross-tab/process lease;
- T008 remains responsible for accepted Raw revision retention/pruning;
- `.prev` recovery evidence is intentionally retained after T006 commit until later verified cleanup/retention policy owns it;
- live automated/programmatic ChatGPT acquisition remains disabled.
