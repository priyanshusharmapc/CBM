# Source Layout

Production source is initialized by T001 with an intentionally inert bootstrap.

The planned module boundaries are:

- `bootstrap/`: userscript startup and capability entry point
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
- `interop/`: external harness contract
- `workers/`: bounded off-main-thread local processing
- `shared/`: cross-cutting constants and types

Empty planned modules are not populated ahead of their dependency-ordered tasks.

## T001 safety boundary

The bootstrap must remain free of provider acquisition, network requests, DOM
mutation, archive writes and browser-state authority. Live automated/programmatic
ChatGPT acquisition remains disabled until its separate compliance gate passes.
