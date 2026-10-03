# ADR-0016: Typed normalized rich-content model

Status: Accepted

## Context

T015 implements REQ-DATA-007 through REQ-DATA-010 and REQ-INGEST-005 through REQ-INGEST-006.

Raw provider evidence remains the canonical source record, but deterministic renderers and later ingestion adapters require one common normalized model that preserves rich provider-exposed content without collapsing everything into text or guessing future semantics.

The model must also draw a hard boundary around provider-exposed reasoning metadata. Provider-visible summaries may be archived. Hidden/private chain-of-thought is not an extraction target.

## Decision

### Typed message content

Normalized message content uses explicit discriminated blocks for:

- text;
- code;
- execution output;
- file attachment;
- image;
- audio/transcription;
- video/realtime-media reference;
- citation/reference;
- search/source group;
- tool call;
- tool result;
- Canvas/Text Doc/artifact;
- Deep Research;
- provider-exposed reasoning summary;
- unknown provider content.

Each block retains JSON-compatible source extras where present.

### Non-message objects

Provider-exposed Canvas/Text Docs/artifacts and other provider objects that do not belong to a message remain explicit conversation-level `nonMessageObjects`.

They are not converted into synthetic messages or flattened into generic text.

Known object kinds remain typed. Future object kinds may be carried as `unknown` with raw JSON and the diagnostic `UNKNOWN_PROVIDER_OBJECT`.

### Citations and references

The normalizer preserves provider-exposed title, URL and source identity.

If a citation has neither URL nor source identity, it must retain a diagnostic explaining that the reference is unresolved. The product never manufactures a destination.

### Unknown and future content

Unknown provider roles become normalized role `other` while preserving the exact source role.

Unknown asset categories become category `other` while preserving the exact source category.

Unknown/future content can be represented as an explicit `unknown` block with raw JSON and `UNKNOWN_PROVIDER_CONTENT`.

If a source adapter presents an undeclared runtime block type instead of mapping it to explicit unknown evidence, normalization fails with `UNSUPPORTED_SOURCE_BLOCK`.

Non-JSON, cyclic or undefined-containing raw evidence fails conservatively rather than being recursively treated as understood data.

### Reasoning boundary

Only provider-exposed reasoning summaries/metadata may become normalized content.

Inputs identified as private reasoning or chain-of-thought fail with `PRIVATE_REASONING_FORBIDDEN`.

No implementation or qualification step attempts to obtain hidden/private chain-of-thought.

### Readback validation

Serialized normalized messages and conversations are validated on parse.

A known block `kind` is not sufficient by itself. Required fields, nullable fields, asset/category shape, citation diagnostics, semantic exposure markers and unknown diagnostics are validated before the object is accepted as normalized data.

Malformed normalized data therefore fails conservatively rather than being silently reinterpreted.

### Persistence boundary

T015 defines the common normalized domain model and Archive Contract projection.

It does not acquire provider data, parse official exports, render Markdown/DOCX, or promote a normalized candidate into accepted archive state. Those responsibilities remain with later ingestion, renderer, verifier and transaction tasks.

## Consequences

- T016 and later source adapters can target one typed model;
- renderers can distinguish rich content rather than guessing from strings;
- unknown provider evolution can survive without pretending to be understood;
- non-message artifacts stay explicit;
- unresolved citations remain honest and diagnosable;
- provider-exposed reasoning summaries remain distinguishable from hidden/private reasoning;
- normalized JSON readback is fail-safe against malformed known block shapes.

## Validation

T015 qualification proves:

- every supported rich-content block family normalizes and round-trips;
- provider-exposed non-message objects remain explicit at conversation level;
- unknown roles and asset categories preserve exact source values;
- same normalized JSON parses back to the same model;
- unresolved references require diagnostics and never receive fabricated destinations;
- Canvas/Text Docs/artifacts remain explicit;
- Deep Research remains explicit with source references/raw payload;
- provider-exposed reasoning summaries are accepted;
- private reasoning/chain-of-thought is rejected;
- unknown/future content remains raw/unknown or fails conservatively;
- malformed known normalized blocks fail on readback;
- Archive System machine/human contracts publish the same T015 boundary.

Live automated/programmatic ChatGPT acquisition remains disabled.
