# ADR-0011: Immutable logical attachments and optional SHA-256 physical deduplication

Status: Accepted

## Context

T009 implements REQ-DATA-014, REQ-INT-011, and REQ-TEST-022 over the T003 identity, T004 path, T056 filesystem, T011 SQLite, and T006 transaction foundations.

Attachments are source objects, not conversation derivatives. A stable provider attachment/file identity must not become a revision chain merely because a later accepted conversation revision references the same object. At the same time, distinct logical objects may contain identical bytes and may optionally share one physical byte object.

## Decision

Provider attachment/file ID is the preferred immutable logical identity.

When provider ID is unavailable, derive a deterministic fallback identity using SHA-256 over a canonical source-context tuple containing:

- conversation ID;
- source message identity when available, otherwise source event/tree path;
- occurrence ordinal;
- normalized original filename;
- normalized MIME type;
- byte size;
- content SHA-256.

Transient/signed URLs, cookies, credentials, browser-private handles, and local cache keys are excluded from identity.

Logical asset IDs use disjoint provider and fallback namespaces. SQLite `assets` stores the immutable logical object, and `conversation_assets` records accepted revision relationships and source provenance.

A later accepted revision that references the same logical identity and same accepted SHA-256 reuses the existing asset row and physical bytes. If bytes are not retrieved again, an existing accepted physical object remains valid and is never deleted merely because later retrieval was absent.

The same provider ID with a different candidate SHA-256 is a fail-closed integrity anomaly. T009 changes only the asset integrity state to `HASH_DRIFT`; it does not overwrite accepted bytes, change the accepted hash, create a versioned attachment, or add the anomalous candidate relation.

Physical deduplication is optional.

Without physical deduplication, the caller supplies the identity-aware logical archive path produced by the path/collision layer, normally under the applicable `Attachments/` path.

With physical deduplication enabled, the accepted byte object is stored at:

`Asset Store/SHA-256/<first-two-hex>/<sha256>.blob`

Multiple distinct logical asset rows may point to that same physical byte object when staged bytes compare equal. The logical provider/fallback identity, original name, MIME type, byte size, provenance, and conversation/revision relationships remain independent.

T009 consumes an already staged candidate file and accepted SHA-256 evidence rather than loading an arbitrary entire attachment into memory. It verifies staged byte size and byte-for-byte equality after physical copy/reuse through the bounded T056 filesystem adapter.

If physical bytes are successfully created but SQLite mutation subsequently fails, the unreferenced bytes are retained rather than destructively guessed away. A later reconciliation may safely reuse or clean orphan content-addressed bytes. Canonical logical acceptance exists only after the SQLite relation commits.

## Boundaries

T009 does not:

- implement provider acquisition;
- decide source completeness;
- create conversation-style attachment revisions;
- implement Project Source semantics;
- resolve true unrelated logical-path collisions itself;
- implement the durable problem registry owned by T020;
- implement final cross-process locking owned by T052.

Live automated/programmatic ChatGPT acquisition remains disabled.

## Validation

Qualification proves:

- same filename with different provider IDs remains logically distinct;
- same provider ID across revisions reuses one immutable logical asset;
- absent later retrieval does not remove accepted bytes;
- same provider ID with changed SHA-256 fails closed and preserves the accepted object;
- optional SHA-256 physical deduplication allows distinct logical assets to reuse one verified physical object;
- fallback identity is deterministic and source-context-bound;
- full repository typecheck, tests, deterministic build, and scaffold/no-network verification remain green.
