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
Conversation - Full Fidelity.docx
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

## Live acquisition

The architecture may define an adapter boundary for provider-facing acquisition, but live automated/programmatic ChatGPT extraction remains disabled until the exact service surface has a documented permitted basis.

Official export and manual/external ingestion remain distinct, unblocked source classes.
