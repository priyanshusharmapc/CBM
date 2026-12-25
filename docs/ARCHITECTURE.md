# Architecture Overview

This document is an implementation-facing projection of the canonical Drive specification. It is not a replacement for stable `REQ-*` requirements.

## Core principle

The system treats accepted archive information as a lower bound that a later candidate must not silently destroy.

A candidate is staged, compared, verified and only then promoted.

## Planned planes

### Deterministic archive plane
Owns:

- canonical identities;
- accepted Raw revision hashes;
- normalized deterministic representation;
- Standard and Full Fidelity outputs;
- assets and source relationships;
- revision state;
- archive/index transactions;
- verification;
- run/problem/collision state;
- deterministic collision classification, decision-window state, Version N allocation, and persistence-ready resolution records;
- semantic work cues.

No LLM determines accepted/rejected archive replacement safety.

### Semantic plane
Authorized harnesses may derive R0-R4 semantic projections bound to an exact accepted revision/hash and methodology.

Semantic lag/failure does not invalidate deterministic archive acceptance.

## Planned storage

Canonical durable archive:

```text
General/
Projects/
Archive System/
Index/Archive Index.sqlite
_integrity/
_issues/
_logs/
_transactions/
BACKUP_COMPLETE.json
```

Conversation current outputs:

```text
Raw Conversation.json
Normalized Conversation.json
Conversation.md
Conversation.docx
Conversation - Full Fidelity.md
Attachments/
Revisions/
```

SQLite indexes durable archive state but does not replace Raw conversation files or asset bytes.

## Planned implementation modules

- `bootstrap`: startup and capability detection
- `ui`: foreground manager, settings, progress, problems
- `application`: workflow orchestration
- `scheduler`: provider request pacing/retry
- `ingest`: source adapters and completeness
- `domain`: identities, normalized models, comparison classes
- `archive`: transactions, paths, revisions
- `filesystem`: local directory I/O
- `index`: SQLite state
- `render`: Markdown, DOCX, reader, packages
- `verify`: independent verification
- `logging`: summary and forensic events
- `security`: sanitization/redaction/path protection
- `interop`: external-harness contract
- `workers`: bounded off-main-thread processing

### Phase 2 runtime composition

- `bootstrap/production-entrypoint.ts` is the thin composition root. Typed sibling modules own `entrypoint-presenters.ts` (presentation), `entrypoint-resume.ts` (Resume/current-thread state), `entrypoint-archive-outputs.ts` (attach, visibility, verification, derived outputs), `entrypoint-live-discovery.ts` (inventory/live-first source), and `entrypoint-run-controller.ts` (run/Resume execution).
- `filesystem/indexeddb-handle-cache.ts` is the browser-private, non-authoritative directory-handle cache described by [ADR-0047](adr/0047-permission-aware-archive-reconnect.md). It stores only a convenience handle/UUID pointer; the canonical archive and `Index/Archive Index.sqlite` remain authoritative.
- `logging/run-log-retention.ts` keeps all run logs by default. A bounded `logging.runLogRetention` policy runs only after durable finalization, keeps the newest seven-run floor, and excludes active, resumable, failed, problem-bearing, and non-HEALTHY runs. Archive Index run rows remain intact.

## Transaction model

Each conversation is an independent commit unit.

Planned state flow:

```text
PREPARED
  -> STAGED
  -> VERIFIED
  -> INDEX_STAGED
  -> PROMOTING
  -> COMMITTED
```

Only `COMMITTED` establishes a new accepted revision.

A later conversation failure must not roll back an earlier committed conversation.

## Collision resolution

T004 plans canonical paths and detects distinct-identity collision candidates. T005 resolves those true collisions as pure deterministic data:

- same canonical identity at the requested path is an update, not a collision;
- unrelated identity opens an exact ten-second decision window;
- manual choices and timeout fallback use only safe non-overwriting Version N paths;
- final resolution rechecks current occupancy;
- no safe path fails closed;
- immutable resolution records are prepared for later SQLite/log/run-report persistence.

T006 integrates the chosen path with transaction promotion, T011 persists authoritative collision rows, T028 persists forensic evidence, and later UI tasks render the countdown/choices/results. T052 adds cross-tab/process locking and accepted-base-hash compare-and-swap.

## Output baseline

[ADR-0044](adr/0044-output-set-v2.md) defines the active five-file set.
T031 stores accepted Raw bytes and produces the self-contained Normalized
schema 2.0.0, including full tree evidence, active path and an attachment
inventory. T032 emits Standard and Full Fidelity Markdown. T033 emits the
single Standard DOCX directly as structural OOXML, including native OMML
when conversion succeeds. T034 supplies the shared turn projection. Only
Full Fidelity Markdown carries message numbers and the alternate-branch
appendix. Supported inline citation positions and per-message Sources lists
come from the shared reading-copy projection.

Output Format Version 2 is recorded in SQLite and `_record.json`. T037
regenerates older derivatives from accepted Raw without acquiring source again
or creating a revision. Refresh removes any retired Full Fidelity DOCX in
the refreshed set. The Archive System's 1.2.0 contract upgrades eligible
older generated documents on attach before validation. The Archive Index
schema remains 3.

The default-on archive-level Offline Reader loads transcripts on demand
from local files and displays accepted Markdown with bundled math and
sanitization. It can be regenerated independently. The optional Redacted
Share Copy is heuristic and review-required. Both are derived and T041
verifies them separately from the canonical output set.

## Output verification

Generation and verification are independent.

Markdown:
- deterministic serializer;
- independent parser/structure validation;
- source-to-output coverage checks.

DOCX:
- direct OOXML generation;
- package/relationship validation;
- independent semantic extraction;
- independent rendered visual QA.

Renderer success alone is never proof of verified completeness.

T038 is the core reopen, hash, count, representative-region, coverage, and source-completeness verifier. It does not parse Markdown and it does not validate the DOCX package. T039 is the independent Markdown parser. T040 is the independent DOCX package, semantic, and reader verifier. It does not import the DOCX producer. T030 remains the multi-axis completion evaluator.

T030 is that evaluator. It does not replace T038, it does not parse Markdown, and it does not inspect DOCX packages. A caller may supply a T039 result or a T040 result as evidence. Missing evidence does not claim Markdown fidelity or DOCX package verification. Source/content, asset, output presence, verifier, logger, problem, transaction, and index states stay separate. A durable execution report is written under `_logs/<run-id>/execution-report.json`. T021 still cannot declare final completion.

## Live acquisition

The signed-in live adapter is restored under ADR-0037 for explicit foreground-user runs. ADR-0043 describes the durable reviewed Current Thread target and remains Proposed pending exact-build owner acceptance. It remains compliance-gated and readiness-gated: the exact service surface and owner-authorized exact-build qualification must be evidenced before release, and the adapter must not bypass authentication, CAPTCHA, rate limits, anti-abuse controls, or other protective measures.

Official export and manual/external ingestion remain distinct fallback source classes.
