# ADR-0006: Capability-gated local filesystem adapter and safe replace primitives

Status: Accepted

## Context

T056 implements the local filesystem capability boundary required by:

- REQ-ARCH-002
- REQ-ARCH-009
- REQ-COMP-007
- REQ-INT-007

The archive filesystem is durable authority, while browser-private handles/caches are convenience only. Full-directory support must be proven by actual writable-directory semantics rather than browser-name assumptions. Platform replace behavior is not assumed atomic.

## Decision

Implement a `src/filesystem/` layer with:

- File System Access style structural interfaces so browser handles and deterministic test doubles share the same contract;
- a user-selected directory root;
- capability detection separated from full-directory qualification;
- a create/write/close/readback/remove qualification probe that never overwrites a pre-existing probe;
- canonical archive-relative path validation before handle traversal;
- chunk-bounded reads and internal splitting of oversized caller write chunks;
- volatile handle caching explicitly marked non-authoritative;
- `.next` staging and `.prev` prior-state recovery evidence;
- verification of the prior snapshot before destructive target overwrite;
- readback comparison after promotion and recovery copies;
- explicit cleanup only after the caller's higher-level verification/transaction decision.

## Boundaries

T056 does not decide archive transaction commit state. T006 owns that state machine.

T056 does not implement cross-tab/process writer locking. T052 owns the archive-visible lease and accepted-base-hash compare-and-swap.

T056 does not implement SQLite state. T011 consumes this adapter after T056.

T056 does not enable provider acquisition or network behavior.

## Consequences

- Losing cached browser state cannot lose archive truth.
- Traversal/out-of-root filesystem mutation is rejected before handle traversal.
- Large writes cannot bypass the adapter's bounded chunk size by supplying one oversized input chunk.
- Interrupted destructive replacement retains staged/prior evidence that a later transaction recovery decision can inspect.
- A corrupt/unverified prior snapshot blocks destructive target overwrite.
- Support claims are capability evidence, not user-agent guesses.

## Validation

Before merge:

- strict TypeScript typecheck;
- all existing unit/contract tests;
- T056 path-safety tests;
- T056 filesystem adapter tests;
- T056 interrupted replacement/recovery tests;
- Archive Contract projection test;
- deterministic userscript build and scaffold/no-network verification;
- GitHub Actions success on the PR head.

Live automated/programmatic ChatGPT acquisition remains disabled.
