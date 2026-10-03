# Source Layout

Production source was initialized by T001 with an intentionally inert bootstrap.

Implemented module slices:

- `bootstrap/`: T001 userscript startup/build boundary
- `shared/`: cross-cutting constants
- `interop/archive-system/`: T002 self-describing Archive System contract generator
- `domain/identity.ts`: T003 canonical Project/conversation/Project Source identity and producer-neutral identity semantics

Planned module boundaries:

- `ui/`: launcher and foreground manager
- `application/`: workflow orchestration
- `scheduler/`: permitted request admission, pacing, retry and cooldown
- `ingest/`: source adapters and completeness
- `domain/`: remaining normalized models and deterministic comparisons
- `archive/`: transactions, paths and revisions
- `filesystem/`: capability-gated local filesystem adapter
- `index/`: canonical SQLite index integration
- `render/`: Markdown, DOCX and optional derived views
- `verify/`: implementation-independent verification
- `logging/`: summary and forensic event system
- `security/`: sanitization, redaction and path protection
- `workers/`: bounded off-main-thread local processing

Empty planned modules are not populated ahead of their dependency-ordered tasks.

## T001-T003 safety boundary

The bootstrap, Archive System contract generator, and canonical identity domain layer remain free of provider acquisition, network requests, DOM mutation, filesystem mutation, SQLite mutation, and browser-state authority.

T003 does not allocate paths, derive fallback identities, or accept/promote archive candidates. Those responsibilities remain with their owning later tasks. Live automated/programmatic ChatGPT acquisition remains disabled until its separate compliance gate passes.
