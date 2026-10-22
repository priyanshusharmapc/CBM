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

T031 writes `Raw Conversation.json`, `Normalized Conversation.json`, and `_record.json`.

Raw JSON remains the highest stored conversation evidence and keeps the provider mapping/tree. Normalized JSON is the deterministic T015 projection plus complete branch/tree evidence in `sourceExtras.branchTree`. No branch annex is required.

The baseline emits no HTML file. T032 writes `Conversation.md` and `Conversation - Full Fidelity.md` with the project-owned serializer. T033 writes `Conversation.docx` and `Conversation - Full Fidelity.docx` with dolanmiu/docx 9.8.1 as direct structural OOXML and does not convert HTML. T034 applies one shared active-path projection to both: provider path when branch evidence is usable, sequential message and exchange numbers, a full verbatim Prompt Index, and source timestamps only when present. Absent timestamps stay unknown. T035 serializes Deep Research report headings, tables, code, citations, and sources in both profiles, and serializes Full Fidelity activity regions plus tool, execution, reasoning, artifact, multimodal, system, and unknown events in source order. Standard output keeps the T032 auxiliary suppression. T040 does not verify these bytes.

SHA-256 covers the accepted baseline artifacts. T038 reopens those bytes and compares the hashes independently of the producers.

T036 adds optional derived outputs only. The Redacted Share Copy is T029 redaction of the accepted Markdown artifacts, with a heuristic-incomplete report. The Offline Reader is a read-only static view that uses the T034 path for navigation and the T011 canonical conversation and project identities for grouping. Neither output is archive authority, neither is a current conversation file, and neither upgrades canonical completeness. Canonical transcripts still do not include an HTML artifact. Reader HTML lives only under the derived reader package.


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

The signed-in live adapter is restored under ADR-0037 for explicit foreground-user runs. It remains compliance-gated and readiness-gated: the exact service surface and owner-authorized exact-build qualification must be evidenced before release, and the adapter must not bypass authentication, CAPTCHA, rate limits, anti-abuse controls, or other protective measures.

Official export and manual/external ingestion remain distinct fallback source classes.
