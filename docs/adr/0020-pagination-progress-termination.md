# ADR-0020: Explicit pagination progress and termination proof

Status: Accepted

## Context

T019 implements REQ-INGEST-007.

Paginated inventory, conversation-detail, and source-discovery chains are correctness boundaries, not merely transport loops. A loop ending because a request failed, a cursor repeated, a page contained no new logical information, or a configured bound was reached must not be mistaken for complete source discovery.

Opaque provider cursors are particularly unsafe as completion evidence. A cursor can change while the logical result set makes no progress, and opaque tokens can form multi-page cycles.

T017 requires proven parser/source termination before a structured source can claim COMPLETE. T018 refuses to let incomplete discovery replace stronger accepted state. T019 supplies the deterministic evidence those policies require.

## Decision

### One proof per pagination chain

Each paginated chain owns one `PaginationProgressTracker`.

The tracker records:

- pages observed;
- bytes observed;
- total items observed;
- newly discovered logical items after caller-side canonical deduplication;
- request/next cursor presence;
- cumulative page evidence;
- count of distinct non-null opaque cursors observed;
- explicit terminal/incomplete reason.

Raw opaque cursor values are used only in runtime state for chain/cycle validation. They are not required to be persisted in the proof.

### Cursor-chain continuity

The request cursor for each observed page must equal the next cursor emitted by the prior page.

A mismatch terminates the proof as `INCOMPLETE / CURSOR_CHAIN_MISMATCH`.

A next cursor that equals a cursor already used as a prior page request terminates the proof as `INCOMPLETE / REPEATED_CURSOR`. This detects opaque cycles without interpreting cursor contents.

### Logical progress

A non-terminal page must discover at least one new logical item after caller-side canonical identity/deduplication.

A changing cursor with zero new logical items is `INCOMPLETE / NON_PROGRESS`.

This prevents a provider from appearing to progress merely by rotating opaque cursor values over duplicate content.

### Positive termination

A chain becomes `COMPLETE` only when a valid observed page supplies an explicit terminal cursor, represented by `nextCursor = null`.

An empty terminal page is allowed. Positive source exhaustion is termination evidence even when that final page contains zero items.

A chain ending for any other reason is not complete.

### Bounds

Pagination limits require positive safe-integer `maxPages` and `maxBytes`.

If a page exceeds the byte bound, the proof becomes `INCOMPLETE / BYTE_BOUND_EXHAUSTED`.

If another page is required but the current cumulative page or byte budget is exhausted, the proof becomes `INCOMPLETE` with the matching bound reason.

Bounds are safety stops, not evidence that the provider is exhausted.

### Malformed, uncertain, and aborted chains

Malformed page/cursor/count data becomes `INCOMPLETE / MALFORMED_PAGE`.

If the upstream ends without an explicit terminal cursor, the result is `INCOMPLETE / UNCERTAIN_TERMINATION`.

Explicit cancellation before terminal proof becomes `INCOMPLETE / ABORTED`.

After COMPLETE or INCOMPLETE termination, additional observations are rejected so later calls cannot mutate the concluded proof.

### Integration

`paginationTerminationProven(proof)` is true only for a COMPLETE proof whose reason is `SOURCE_EXHAUSTED` and which actually observed the terminal cursor.

T017 structured-complete classification may consume that boolean as parser/source termination evidence.

T018 anti-downgrade logic already treats incomplete discovery as unsafe for replacement. Therefore an INCOMPLETE pagination proof can never become a shortcut around accepted-state safety.

## Consequences

- cursor changes are never mistaken for proof of logical progress;
- cursor cycles fail visibly even when cursor tokens are opaque;
- bounds never masquerade as successful exhaustion;
- source completion claims have inspectable page/byte/item/new-item evidence;
- raw cursor persistence is unnecessary for the machine proof;
- T017 and T018 can consume one deterministic completion signal;
- no provider network behavior is introduced by T019.

## Boundaries

T019 does not:

- perform provider acquisition;
- decide retry/backoff policy;
- classify HTTP failures, owned by T020 and later recovery work;
- persist problems;
- accept or promote conversation candidates;
- enable live automated/programmatic ChatGPT acquisition.

## Validation

Qualification proves:

- normal multi-page completion with explicit terminal cursor;
- empty terminal page success;
- opaque multi-page cursor-cycle detection;
- non-progress detection despite cursor change;
- request-cursor chain mismatch detection;
- malformed page handling;
- page-bound exhaustion;
- byte-bound exhaustion;
- over-bound terminal page rejection;
- uncertain termination;
- abort handling;
- post-termination immutability;
- invalid limit rejection;
- Archive System machine/human contract publication.

Live automated/programmatic ChatGPT acquisition remains disabled.
