# ADR-0007: Canonical SQLite Archive Index worker, schema, and rebuild boundary

Status: Accepted

## Context

T011 implements REQ-IDX-001 through REQ-IDX-007 after T056 established a qualified local filesystem adapter.

The canonical index must be SQLite, live at `Index/Archive Index.sqlite`, remain producer-neutral, coexist with revision-bound R0-R4 semantic records, preserve substantive archive bytes outside SQLite, expose deterministic hierarchy ordering, remain rebuildable from accepted archive files/manifests, and support read-only portable projections.

The pinned official package is `@sqlite.org/sqlite-wasm@3.53.4-build2`. The older Worker1 promiser API is deprecated upstream, so T011 uses a plain dedicated ES module Worker around `sqlite3InitModule`.

## Decision

Implement:

- schema version 2 with the canonical Data Model tables and nullable starred/archived/pinned conversation-state columns migrated forward from version 1;
- `archive_hierarchy` and current-revision views;
- explicit schema/contract metadata and one archive-state singleton;
- one-current-revision uniqueness;
- deterministic and semantic tables in the same database under separate ownership;
- a dedicated worker protocol that keeps SQLite mutation off the UI thread;
- transient worker databases imported from/exported to external SQLite bytes;
- explicit WASM-heap ownership transfer for deserialization using the pinned official package's `wasm.allocFromTypedArray()` plus `SQLITE_DESERIALIZE_FREEONCLOSE | SQLITE_DESERIALIZE_RESIZEABLE`;
- canonical external file staging through T056 at `Index/Archive Index.sqlite`;
- deterministic rebuild snapshots that refuse to erase existing semantic history;
- read-only JSONL, TSV, and Markdown hierarchy projections;
- independent `quick_check`, foreign-key, schema-version, and archive-state validation;
- executable schema SQL in the self-describing Archive System.

OPFS and browser-private storage are not canonical authority. The worker owns an in-memory SQLite handle and exchanges database bytes with the archive/filesystem transaction layer.

## Boundaries

T011 does not:

- decide candidate acceptance;
- decide per-conversation transaction COMMITTED state;
- implement T052 cross-process locking;
- derive R0-R4 semantics;
- store Raw/Normalized/Markdown/DOCX/attachment/Project Source bodies as canonical SQLite blobs;
- enable provider acquisition or network behavior.

T006 consumes this index layer for transaction promotion. T012 owns semantic workflow behavior beyond the schema slots. T052 protects concurrent writers.

## Rebuild safety

Deterministic rebuild operates from a structured projection of accepted archive/manifests and an archive-state record.

The rebuild refuses to delete existing revision-bound semantic history. A later recovery/harness workflow must explicitly preserve or restore semantic rows rather than silently discarding them.

## Validation

Before merge:

- pinned install;
- strict TypeScript typecheck;
- real `@sqlite.org/sqlite-wasm/node` schema/import/export tests;
- deterministic rebuild and hierarchy projection tests;
- canonical external file staging/bounded-read tests;
- dedicated worker-session tests;
- Archive System executable-schema contract tests;
- all existing tests;
- deterministic userscript + SQLite worker build;
- scaffold/no-network verification;
- GitHub Actions success on PR head.

Live automated/programmatic ChatGPT acquisition remains disabled.
