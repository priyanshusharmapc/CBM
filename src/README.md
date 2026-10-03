# Source Layout

Production source was initialized by T001 with an intentionally inert bootstrap.

Implemented module slices:

- `bootstrap/`: T001 userscript startup/build boundary
- `shared/`: cross-cutting constants
- `interop/archive-system/`: T002 self-describing Archive System contract generator
- `domain/identity.ts`: T003 canonical Project/conversation/Project Source identity and producer-neutral identity semantics
- `archive/path-planner.ts`: T004 pure identity-aware archive hierarchy, sanitization, attachment naming, descendant-budget planning, and pending-collision detection
- `archive/collision-resolver.ts`: T005 pure true-collision classification, ten-second decision-window state, safe Version N allocation, and persistence-ready result summaries
- `filesystem/`: T056 capability-gated File System Access adapter, archive-relative path guard, bounded local I/O, and safe stage/replace/recovery primitives\n- `index/`: T011 canonical SQLite Archive Index schema, deterministic rebuild/projections, external file staging, real WASM import/export, and dedicated-worker protocol

Planned module boundaries:

- `ui/`: launcher and foreground manager
- `application/`: workflow orchestration
- `scheduler/`: permitted request admission, pacing, retry and cooldown
- `ingest/`: source adapters and completeness
- `domain/`: remaining normalized models and deterministic comparisons
- `archive/`: transactions, paths and revisions
- `index/`: canonical SQLite index integration
- `render/`: Markdown, DOCX and optional derived views
- `verify/`: implementation-independent verification
- `logging/`: summary and forensic event system
- `security/`: sanitization, redaction and path protection
- `workers/`: bounded off-main-thread local processing

Empty planned modules are not populated ahead of their dependency-ordered tasks.

## T001-T005 pure-data safety boundary

The bootstrap, Archive System contract generator, and canonical identity domain layer remain free of provider acquisition, network requests, DOM mutation, filesystem mutation, SQLite mutation, and browser-state authority.

T004 allocates and budgets archive-relative paths as pure data. T005 resolves true collision decisions as pure data, including manual/timeout Version N outcomes and persistence-ready records, but still performs no filesystem, SQLite, log, DOM, transaction-promotion, or network mutation.

## T056 filesystem boundary

T056 is the first local filesystem mutation layer. It operates only under a user-selected directory handle, rejects traversal/out-of-root paths, bounds read/write chunks, treats handle caches as non-authoritative, qualifies full-directory support by actual write/read/delete semantics, and retains verified `.next`/`.prev` evidence around replacement. It does not perform provider acquisition, SQLite mutation, transaction commit decisions, logging, or cross-process locking. T006, T011, T028, and T052 own those later integration surfaces. Live automated/programmatic ChatGPT acquisition remains disabled until its separate compliance gate passes.


## T011 SQLite index boundary

T011 owns schema version 1, real SQLite WASM import/export, hierarchy/read-only projections, deterministic rebuild mechanics, canonical external index-path staging, and the dedicated worker protocol. Substantive conversation/source bytes remain outside SQLite. T011 does not decide transaction COMMITTED state, cross-process locking, semantic derivation, or provider acquisition. T006, T052, and T012 own those later layers.
