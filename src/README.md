# Source Layout

Production source was initialized by T001 with an intentionally inert bootstrap.

Implemented module slices:

- `bootstrap/`: T001 userscript startup/build boundary
- `shared/`: cross-cutting constants
- `interop/archive-system/`: T002 self-describing Archive System contract generator

Planned module boundaries:

- `ui/`: launcher and foreground manager
- `application/`: workflow orchestration
- `scheduler/`: permitted request admission, pacing, retry and cooldown
- `ingest/`: source adapters and completeness
- `domain/`: identities, normalized models and deterministic comparisons
- `archive/`: transactions, paths and revisions
- `filesystem/`: capability-gated local filesystem adapter
- `index/`: canonical SQLite index integration
- `render/`: Markdown, DOCX and optional derived views
- `verify/`: implementation-independent verification
- `logging/`: summary and forensic event system
- `security/`: sanitization, redaction and path protection
- `workers/`: bounded off-main-thread local processing

Empty planned modules are not populated ahead of their dependency-ordered tasks.

## T001/T002 safety boundary

The bootstrap and Archive System contract generator remain free of provider acquisition, network requests, DOM mutation, filesystem mutation, SQLite mutation, and browser-state authority.

T002 produces deterministic in-memory Archive System artifacts only. T056 later owns safe materialization into the user-selected archive root. Live automated/programmatic ChatGPT acquisition remains disabled until its separate compliance gate passes.
