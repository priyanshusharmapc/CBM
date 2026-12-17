# Archive System Contract Implementation

T002 implements the product's self-describing Archive System contract as deterministic TypeScript artifacts.

## Requirements

Primary task requirements:

- REQ-INT-001
- REQ-INT-006
- REQ-HAR-001
- REQ-HAR-002
- REQ-HAR-005
- REQ-HAR-006

## Generated artifact set

The generator produces 24 artifacts beneath `Archive System/` (contract 1.2.0):

- 10 human-readable guides/register views;
- 5 machine contract/register/lineage files (the archive contract, the archive schema catalog, the source lineage, the source register and the external harness protocol);
- 5 JSON schemas: the archive contract, the source register, the semantic write, the external harness protocol and `schemas/normalized-conversation.schema.json` (the published Normalized Conversation schema 2, JSON Schema 2020-12);
- 1 executable SQLite index schema (`sql/archive-index-schema.sql`);
- 3 versioned product-local methodology adaptations.

The machine contract is intentionally usable without prior chat history.

## Output Set v2 as the contract describes it

The contract documents the per-conversation output set of spec 05 section 43, and `archive-schema.json` repeats it in the machine-readable `outputSet` block:

- Five current outputs: `Raw Conversation.json`, `Normalized Conversation.json`, the reading copies `Conversation.md` and `Conversation.docx`, and `Conversation - Full Fidelity.md`. `Conversation - Full Fidelity.docx` is retired: it is not produced and not verified, an older archive may still hold one (tolerated as inert), and regenerating that conversation's outputs deletes it.
- Raw byte authority: `original-bytes` (the exact served body) or `canonical-object`. The label is never omitted or overstated and the Normalized envelope repeats it.
- Normalized schema 2.0.0: a self-contained envelope with one attachment record per logical attachment (provider ID, original name, display name, kind, MIME type, byte size, SHA-256, archive-relative path, message IDs), no pipeline state, and the published schema above.
- Attachment names: the sanitized original name, `name (2).ext` on a clash, `Generated image N.ext` or `Generated file N.ext` for unnamed generated files; the provider ID, never the name, is the identity; existing names are not renamed.
- Output format version: one constant, recorded in the Archive Index and in `_record.json`. An older (or missing) version means the conversation's derivatives are regenerated locally from the accepted Raw, with no provider request and no new revision, when it is next processed or through the Archive tab's Refresh outputs action.
- Offline Reader: archive-level, at `Derived/Offline Reader/index.html` with per-conversation data files loaded on demand under `Derived/Offline Reader/data/`; generated after runs that changed the archive, regenerated from the Archive tab, on by default (switch it off in Settings); it opens over `file://` with no network, shows the reading copy by default with a Full Fidelity toggle, and is derived and disposable.

`tests/contract/archive-system-contract.test.ts` checks the generated guides, the machine contract and the published schema against these statements.

## Boundaries

T002 does not write to the filesystem. T056 owns safe archive-root filesystem materialization.

T002 does not create the executable SQLite schema. T011 owns SQLite schema/migrations while respecting the ownership and authority contract established here.

T002 does not enable provider acquisition or network behavior.

### Boundary with Phase 2 browser/log helpers

The Contract 1.2.0 guides and machine contract already establish the Phase 2 boundary: accepted archive files plus `Index/Archive Index.sqlite` are durable authority, while `Browser-private IndexedDB, OPFS, localStorage, cached directory handles, and UI state are convenience only`. They also describe the five-file Output Set v2, the archive-level derived Offline Reader, and three-accepted-Raw revision retention.

[ADR-0047](adr/0047-permission-aware-archive-reconnect.md) browser handle caching stays outside durable archive schema mutation. It is a non-authoritative IndexedDB convenience pointer; reconnect verifies an existing `Index/Archive Index.sqlite` UUID read-only before runtime initialization and cannot create accepted archive state by itself.

`logging.runLogRetention` (`src/logging/run-log-retention.ts`) is also outside the Archive System schema. Keep-all is the default; bounded post-finalization pruning has a seven-run floor and preserves active, resumable, failed/problem-bearing, and non-HEALTHY logs. Pruning `_logs/<run-id>/` does not change the three-accepted-Raw `Revisions/` contract or delete Archive Index SQLite run rows.

## Validation model

`tests/contract/archive-system-contract.test.ts` simulates a fresh harness that receives only the generated artifact collection and verifies that it can discover:

- archive purpose and authority;
- deterministic versus semantic ownership;
- R0-R4 levels and semantic work states;
- safe-write invariants;
- required Archive System files;
- source lineage and methodology bindings;
- live-acquisition disablement.
