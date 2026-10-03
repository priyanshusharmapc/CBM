# ADR-0017: Official OpenAI export ingestion through the canonical candidate boundary

Status: Accepted

## Context

T016 implements REQ-INGEST-001 and REQ-TEST-012.

The product must accept a user-supplied official OpenAI/ChatGPT export, including conversation JSON and related export assets, without creating a second archive authority or a producer-specific acceptance path.

The export format may be a ZIP, an already extracted folder, or directly supplied conversation JSON. Larger exports may contain numbered conversation JSON shards. Conversation records use a source mapping graph that can contain multiple branches and non-message nodes. Provider format evolution can introduce fields and content types that the current parser does not understand.

T015 already defines the common normalized rich-content model. T003 already defines canonical conversation identity. T006/T011/T013 already define the ordinary archive/index/verification authority. T017 owns formal source trust/completeness classification and manual/DOM recovery. T018 owns deterministic candidate comparison and anti-downgrade acceptance decisions.

## Decision

### User-supplied source only

T016 consumes only material selected or supplied by the user.

It performs no provider network request, session reuse, live ChatGPT acquisition, remote pagination, or hidden API access.

### Accepted input forms

The T016 source abstraction accepts:

- a user-supplied ZIP Blob;
- an already extracted folder represented as bounded entry reads;
- directly supplied conversation JSON.

Conversation files include `conversations.json` and numbered `conversations-*.json` or `conversations_*.json` shards.

### Bounded ZIP handling

ZIP input uses pinned `@zip.js/zip.js` random-access reading.

The reader enables ambiguity checks and strict filename validation. Entry extraction enables CRC-32 and overlapping-entry checks. Conversation JSON is read one shard at a time under configured byte and count limits.

The adapter never eagerly decompresses the entire export.

### Source fingerprinting

A supplied ZIP is fingerprinted with SHA-256 using a bounded incremental implementation over Blob slices rather than `Blob.arrayBuffer()`.

A direct conversation JSON file uses the SHA-256 of its exact supplied bytes.

An extracted folder uses a deterministic manifest SHA-256 over sorted entry paths, byte sizes and per-entry SHA-256 values.

The source fingerprint is provenance/evidence. It does not replace per-conversation Raw and Normalized hashes.

### Canonical identity and mapping preservation

Every conversation must provide a non-empty source/canonical conversation ID. When both `id` and `conversation_id` are present, they must agree.

The source mapping graph is traversed deterministically from roots through child order, followed by any unvisited/orphan nodes in stable ID order. Every message-bearing node is normalized. T016 does not collapse the export to only `current_node`.

Graph relationship metadata needed to preserve branch structure is retained as normalized message source evidence. The complete source conversation object remains Raw evidence.

### Rich content and unknowns

Known provider-exposed content is mapped only when its source type is explicit enough to do so safely. The adapter delegates the resulting typed content to the T015 normalizer.

Unrecognized content becomes explicit T015 unknown raw evidence. Unknown top-level conversation fields are retained in normalized source extras and remain fully present in Raw evidence.

Private/hidden chain-of-thought is not sought or inferred. Only provider-exposed content present in the supplied export is processed, and T015's reasoning boundary remains authoritative.

### Related assets

Non-conversation export entries form a lazy asset catalog.

Provider asset pointers are resolved deterministically against supplied export entry paths when possible. Missing or multiply matching assets produce diagnostics. T016 never resolves a missing asset by making a network request or inventing a destination.

The catalog preserves entry metadata without forcing all asset bytes into memory. Later attachment ingestion can request individual bounded entry reads.

### Duplicate canonical IDs

An identical duplicate conversation across shards is deduplicated and recorded as informational evidence.

Two records with the same canonical conversation ID but different Raw/Normalized hashes are a divergent source condition and fail closed with `DUPLICATE_CONVERSATION_ID`.

### Source-neutral canonical candidate

All source adapters converge on `CanonicalIngestionCandidate`.

That contract contains:

- T003 canonical conversation identity;
- display title;
- source-preserved Raw JSON and SHA-256;
- T015 Normalized Conversation JSON and SHA-256;
- source fingerprint and producer provenance;
- referenced-asset relationships;
- non-authoritative diagnostics.

The candidate verifier checks identity binding, Raw hash, Normalized hash and independent normalized readback before a later workflow can use the candidate.

A source-neutral projection deliberately excludes producer provenance and source-specific Raw bytes. Equivalent producers must converge on canonical identity, normalized deterministic content and asset relationships.

### Trust and acceptance remain later responsibilities

T016 does not assign `structured-complete`, `structured-partial`, `DOM-fallback`, `manual-recovery`, or `unknown` trust classes. T017 owns those classifications.

T016 diagnostics such as unresolved assets are evidence for T017, not a substitute for T017's completeness decision.

T016 also does not decide whether a candidate is identical, continuation, enrichment, repair, stale, divergent or uncertain. T018 owns deterministic comparison and anti-downgrade acceptance.

## Consequences

- official exports use the same canonical identity and normalized model as other producers;
- Raw export evidence remains source-specific while deterministic normalized output can converge;
- large ZIPs do not require full eager extraction;
- numbered conversation shards are supported without creating multiple archive authorities;
- all source branches are preserved instead of silently selecting one branch;
- asset failures are visible and non-networked;
- future source fields survive without guessed semantics;
- T017 and T018 remain cleanly separated from parsing.

## Validation

T016 qualification proves:

- standard incremental SHA-256 vectors;
- direct conversation JSON ingestion;
- numbered shard ordering and identical duplicate deduplication;
- fail-closed divergent duplicate IDs;
- all message-bearing mapping branches survive normalization;
- unknown provider content remains explicit;
- related supplied assets resolve without network access;
- configured entry/JSON byte bounds fail closed;
- a real zip.js-generated ZIP round-trips through the ZIP source adapter;
- the canonical candidate verifier passes official-export output;
- an equivalent native producer candidate converges at the source-neutral candidate projection while retaining different Raw/provenance evidence;
- absence of conversation JSON fails explicitly.

Live automated/programmatic ChatGPT acquisition remains disabled.
