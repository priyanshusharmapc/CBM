# ADR-0018: Source trust classification and recovery admission

Status: Accepted

## Context

T017 implements REQ-INGEST-002, REQ-INGEST-003, and REQ-REC-005.

The archive accepts information from sources with materially different quality. A successful renderer, a valid normalized JSON object, or a visually convincing DOM capture cannot by itself establish that the underlying source was complete or authoritative.

T016 intentionally stopped before assigning formal source trust classes. T018 intentionally owns deterministic acceptance and anti-downgrade decisions. T017 must therefore classify source quality and recovery eligibility without creating a second acceptance engine.

The T011 SQLite schema already provides `ingest_sources.trust_class` and `ingest_sources.completeness_state`, while accepted revisions already preserve `source_class` and `completeness_state`. No schema migration is required.

## Decision

### Trust classes

Every ingestion source is explicitly classified as exactly one of:

- `structured-complete`;
- `structured-partial`;
- `dom-fallback`;
- `manual-recovery`;
- `unknown`.

The independent completeness state is one of:

- `COMPLETE`;
- `PARTIAL`;
- `UNKNOWN`.

### Structured-complete rule

A structured source may be classified `structured-complete` only when all of the following are true:

- parser termination is proven;
- conversation/source mapping is complete;
- required referenced assets/material are accounted for;
- no unsupported material prevents a complete semantic claim;
- every canonical ingestion candidate passes deterministic candidate validation.

If parser termination cannot be proven, classification is `unknown`.

If the structured source parses and candidates validate but mapping, references, or supported semantics are incomplete, classification is `structured-partial`.

### Verified-complete rule

Source completeness and verified completion are separate.

A `structured-complete` source does not acquire a verified-complete claim until independent verification passes and durable verification evidence IDs exist.

A renderer cannot upgrade `PARTIAL` or `UNKNOWN` acquisition to `COMPLETE`.

### Recovery input rule

`dom-fallback` and `manual-recovery` are recovery inputs, not archival authority merely because capture or rendering succeeded.

Their completeness remains `PARTIAL`.

They become eligible to enter the ordinary deterministic acceptance path only when:

- canonical T003/T015 candidate validation passes;
- independent verification passes;
- durable verification evidence IDs exist.

Eligibility is not acceptance. The next authority is T018 deterministic acceptance and, if accepted later, T006 transaction promotion.

T017 never writes accepted conversation state or bypasses the ordinary transaction/index path.

### Unknown rule

`unknown` remains `UNKNOWN`.

Even if a normalized candidate happens to validate, an unknown source is not eligible for ordinary acceptance until it can be classified under a supported structured or recovery class.

### Persistence

Source trust/completeness is persisted to the canonical SQLite `ingest_sources` table with:

- source identity/reference/hash;
- trust class;
- completeness state;
- canonical-candidate validation status;
- independent-verification status;
- verification evidence IDs;
- diagnostics;
- recovery/admission metadata.

Persistence of an ingest-source assessment does not create or mutate accepted conversation/revision state.

### Official export classification

A successfully parsed T016 official export is evaluated as structured input.

Unresolved or ambiguous required asset references prevent a complete claim.

Explicit preserved unknown provider content prevents a complete claim because the bytes are retained but their semantics are not fully supported.

An otherwise closed, mapped, fully accounted and canonical-valid export becomes `structured-complete`.

## Consequences

- source quality is visible and durable independently from render success;
- structured partial inputs cannot be silently relabeled complete;
- manual/DOM recovery can be useful without becoming a privileged producer;
- validated recovery can converge into the same ordinary archive path as any other producer;
- unknown input fails closed;
- T018 receives explicit source class/completeness as evidence for deterministic acceptance;
- no new SQLite authority or acceptance algorithm is introduced.

## Boundaries

T017 does not:

- accept or reject incremental candidates;
- compare against current accepted state;
- promote filesystem/index transactions;
- perform provider network acquisition;
- render human-readable outputs;
- treat DOM/manual capture as verified-complete;
- upgrade partial source completeness based on renderer success.

T018 owns deterministic comparison, acceptance, anti-downgrade, and skip/replace decisions.

## Validation

T017 qualification proves:

- a fully accounted T016 official export becomes `structured-complete`;
- independent verification is still required before verified-complete may be claimed;
- a missing required asset produces `structured-partial` even after verification;
- preserved unsupported provider content produces `structured-partial`;
- unproven parser termination becomes `unknown`;
- manual recovery without independent verification cannot proceed;
- verified manual recovery may proceed to T018 while remaining `PARTIAL`;
- DOM fallback with tampered canonical evidence is rejected;
- unknown input cannot proceed as recovery authority;
- persisted trust/completeness evidence lands in `ingest_sources` without creating accepted conversation state;
- Archive System machine/human contracts publish the same rules.

Live automated/programmatic ChatGPT acquisition remains disabled.
