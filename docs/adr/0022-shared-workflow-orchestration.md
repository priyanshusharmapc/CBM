# ADR-0022: One canonical archive engine for four top-level workflows

Status: Accepted

## Context

T021 implements REQ-PROD-001 through REQ-PROD-004:

- Full Export;
- Incremental Sync;
- Current Thread;
- Recovery from filesystem-first state.

The four workflows differ in how work is selected and initiated, but they must not become four archive implementations. The canonical archive authority remains accepted filesystem artifacts plus `Index/Archive Index.sqlite`.

T014 already defines canonical inventory identity and scope reconciliation. T018 already owns deterministic accepted-versus-candidate comparison. T006 already owns per-conversation transactional promotion. T021 therefore composes those boundaries rather than recreating them.

The final multi-axis completion headline is intentionally not owned by T021. T030 will later combine source/content, assets, outputs, verification, logging, problems, transaction, and index state. T021 must not equate "the loop ended" with "Verified complete."

## Decision

### Four mode adapters, one object engine

The public workflow modes are:

- `full-export`;
- `incremental-sync`;
- `current-thread`;
- `recovery`.

All four resolve their work into `WorkflowConversationSelection` objects and submit those objects to one `CanonicalArchiveObjectEnginePort.processConversation()` boundary.

There are no per-mode archive-engine methods and no per-mode archive namespaces.

### Fixed canonical object pipeline

Every object request carries the same fixed pipeline:

1. selection;
2. source ingestion;
3. source trust;
4. candidate comparison;
5. transaction;
6. outputs;
7. index;
8. verification;
9. reporting.

The fixed ownership boundary is:

- inventory identity/reconciliation: T014;
- deterministic candidate comparison: T018;
- conversation transaction/promotion: T006;
- workflow composition/reporting: T021;
- final completion classification: T030.

Mode is audit/run metadata. It is not permission to change archive safety rules.

### Selection behavior

Full Export and Incremental Sync select from the reconciled T014 inventory.

Duplicate requested conversation IDs collapse by canonical identity. Scope membership never creates a second logical conversation. Unknown selected IDs fail closed.

Current Thread selects exactly one canonical conversation from the reconciled inventory. It uses the same output roles, transaction requirements, index semantics, and independent verification contract as any other workflow. A fast action is not a reduced-quality archive path.

Recovery may begin from filesystem-first conversation state. Recovery selection therefore may be supplied without a live inventory observation, but it must carry:

- canonical/source conversation ID;
- title;
- General/Project context when known;
- Project ID when Project-scoped;
- safe archive-relative path.

Conflicting duplicate recovery context for one canonical conversation fails closed. Exact duplicate recovery observations collapse.

Recovery selection does not grant archival authority. The downstream object engine still owns ordinary source validation, comparison, transaction, output, index, and verification behavior.

### Per-conversation isolation

The orchestrator invokes one conversation at a time through the common object engine.

An engine failure for one conversation is recorded as an object execution failure and does not stop later selected conversations from being attempted. This preserves T006's independent commit-unit rule: a later object failure cannot retroactively roll back an earlier committed conversation.

### Committed-result closure

T021 rejects an object result that claims `COMMITTED` unless all of the following are simultaneously true:

- transaction state is `COMMITTED`;
- required output contract is `SATISFIED`;
- canonical index state is `UPDATED`;
- independent verification state is `PASS`;
- returned archive authority is exactly `canonical-filesystem-and-index`;
- returned conversation identity matches the selected canonical identity.

A mode-specific or foreign archive authority is invalid.

### Reporting boundary

T021 produces a deterministic in-memory orchestration report containing:

- run ID;
- mode;
- canonical archive authority;
- fixed pipeline;
- per-object engine result or engine failure;
- selected/result/failure counts;
- committed/unchanged/rejected/unavailable/failed counts.

The report explicitly states:

- `finalCompletionAuthority = T030`;
- `finalCompletionClassified = false`.

This is deliberate. T021 reports workflow execution facts but cannot issue the final product completion headline.

### Live acquisition boundary

T021 introduces no provider request adapter and no network scheduling.

Synthetic/local candidate sources and future permitted acquisition adapters may feed the common engine, but live automated/programmatic ChatGPT acquisition remains disabled behind the separate compliance gate.

## Consequences

- Full Export, Incremental Sync, Current Thread, and Recovery cannot fork archive authority;
- Current Thread cannot silently use a lower-quality output path;
- Recovery can be filesystem-first without becoming a bypass around ordinary acceptance;
- canonical identity, not scan scope, controls deduplication;
- per-object failure remains isolated;
- orchestration counters are available without prematurely claiming final completion;
- later T022/T023/T030 work can attach resume, scheduler, and completion behavior to one stable workflow contract.

## Boundaries

T021 does not:

- implement remote request admission or scheduling;
- implement retry/backoff/cooldown;
- enable live ChatGPT acquisition;
- implement output renderers;
- implement final multi-axis completion classification;
- create mode-specific archive files or indexes;
- allow Recovery to bypass source trust/comparison/transaction rules.

## Validation

Qualification proves:

- the same canonical conversation can be run through all four modes with one engine port and one fixed pipeline/rules object;
- Full Export and Incremental Sync deduplicate requested scope-overlapping identities;
- Current Thread uses all six required deterministic artifact roles and independent verification;
- Recovery accepts safe filesystem-first selection while retaining canonical authority;
- empty/missing/conflicting selections fail closed;
- one object failure does not prevent a later independent object from executing;
- foreign archive authority is rejected;
- a false COMMITTED result lacking transaction/output/index/verification closure is rejected;
- exact duplicate recovery observations deduplicate;
- unsafe recovery paths are rejected;
- Archive System human/machine contracts publish the same T021 boundary.

Live automated/programmatic ChatGPT acquisition remains disabled.
