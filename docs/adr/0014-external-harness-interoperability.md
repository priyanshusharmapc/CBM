# ADR-0014: Producer-neutral external harness interoperability

Status: Accepted

## Context

T013 implements REQ-INT-002, REQ-HAR-003, REQ-HAR-004, and REQ-TEST-008.

The archive must remain usable and writable by an authorized external harness even when the userscript is not running. The harness must not depend on prior chat context, browser-private state, a hidden producer-specific namespace, or a special import path. At the same time, external-harness support must not weaken deterministic acceptance, semantic ownership, source binding, transaction safety, verification, or the separate live-acquisition compliance gate.

The existing Archive System already publishes the archive contract, schema catalog, source lineage/register, SQLite schema, semantic-write schema, path/collision rules, deterministic transaction rules, and T012 semantic boundaries. T013 makes the cross-producer operation boundary explicit and independently qualifies it.

## Decision

### Language-neutral machine protocol

The archive now contains:

- `Archive System/external-harness-protocol.json`
- `Archive System/schemas/external-harness-protocol.schema.json`

The protocol is versioned independently and is referenced by the archive schema catalog and archive contract. Unsupported protocol/schema/contract versions require mutation refusal rather than inference.

### Bootstrap

A fresh harness begins from the archive root and reads:

- `archive-contract.json`;
- `archive-schema.json`;
- `external-harness-protocol.json`;
- `source-lineage.json`;
- `source-register.json`;
- `sql/archive-index-schema.sql`;
- the canonical `Index/Archive Index.sqlite`;
- current archive write-coordination state before mutation.

No chat history or userscript-local database is required.

### Operation matrix

The protocol publishes these producer-neutral operations:

- `validate-archive`;
- `render-deterministic`;
- `plan-path`;
- `resolve-collision`;
- `update-index`;
- `update-integrity`;
- `write-semantic`;
- `verify-output`.

Each operation declares:

- owner: read-only, deterministic, or semantic;
- whether writer coordination is required;
- whether base compare-and-swap is required;
- whether deterministic or semantic state may change;
- required contract sections;
- required archive artifacts;
- result/acceptance rule.

Pure validation/path/collision planning does not create accepted state. Any operation that mutates canonical deterministic or semantic state requires writer coordination and base compare-and-swap.

### Ownership

Deterministic producers, whether browser or harness, own deterministic archive facts under the same contract. Semantic producers own only R0-R4 plus allocated semantic provenance.

Semantic writes cannot mutate deterministic identity, paths, accepted revision/hash, completeness/trust, transactions, verification, run/collision state, or deterministic semantic-work cues.

Producer identity is provenance only. It does not strengthen or weaken accepted authority.

### Ordinary-state recognition

Harness-produced accepted state uses:

- the ordinary filesystem hierarchy;
- the ordinary SQLite schema;
- the ordinary transaction/change/verification structures;
- the ordinary semantic tables.

There is no foreign-record namespace, special import route, or producer-specific acceptance branch. If a harness creates contract-conforming accepted state, the Backup Manager reads it through the same hierarchy/index/semantic readers used for browser-produced state.

### Independent qualification

REQ-TEST-008 is qualified through a test-only independent harness implementation rather than through production archive-writer, path-planner, collision-resolver, transaction-writer, ledger-writer, or semantic-writer functions.

The independent harness:

1. bootstraps only from generated Archive System artifacts;
2. independently interprets title/path and safe Version N collision rules;
3. opens raw SQLite WASM and executes the published SQL schema;
4. writes ordinary accepted conversation/revision rows plus five verified deterministic-output rows;
5. writes ordinary transaction/change/verification evidence and exact-source semantic/provenance/work state directly under the published schema;
6. computes hashes independently;
7. exports a portable SQLite database image without production transaction, path, collision, ledger, or semantic-writer code.

Production database import/index validation, hierarchy, and semantic read functions then reopen that exported image and must recognize the harness-produced state without special handling.

## Consequences

- an external harness can discover supported operations and ownership from the archive itself;
- browser and harness producers remain equal contract-conforming participants;
- producer-neutral state is recognizable without user-facing migration/import steps;
- unsupported machine-contract versions fail closed before mutation;
- semantic ownership remains separated from deterministic ownership;
- later implementation tasks can supply concrete render/verify/integrity/locking machinery behind the same protocol without redesigning interoperability.

## Boundaries

T013 does not:

- implement the remaining deterministic renderers/verifiers owned by later tasks;
- implement final cross-process lease mechanics owned by T052;
- enable provider-facing live acquisition;
- make a semantic producer a deterministic acceptance authority;
- create a second index/schema/transaction format for harness records.

## Validation

T013 qualification covers:

- exact machine artifact generation and required-path closure;
- fresh bootstrap without chat/userscript state;
- unsupported-version refusal;
- invalid mutating-operation/coordination rejection;
- operation ownership and writer/CAS invariants;
- independent path and collision interpretation;
- independent raw SHA-256 generation;
- independent ordinary-schema deterministic/semantic SQLite writes;
- production SQLite validation of the harness-created database;
- production hierarchy recognition of the harness-created conversation;
- production T012 semantic recognition of harness-created R0-R4/provenance;
- no special foreign record branch;
- full repository typecheck, tests, deterministic build, and scaffold/no-network verification.

Live automated/programmatic ChatGPT acquisition remains disabled.
