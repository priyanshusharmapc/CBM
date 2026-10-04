# ADR-0026: Settings integrity, persistence, migration, and runtime binding

Status: Accepted

## Context

T027 implements REQ-SET-001, REQ-SET-002, and REQ-TEST-007.

The frozen product specification requires every exposed setting to be visible, persistent across reload/navigation/reinjection, restored as its effective runtime value, and proven to change actual runtime behavior. It also forbids dead, UI-only, or hidden contradictory settings.

Several settings govern behaviors owned by other tasks. T023 fixes provider-facing concurrency at one. T057 permits local processing concurrency from one through four. T024/T025 later consume spacing, jitter, timeout, retry, and cooldown-related acquisition policy. T042 later renders the foreground Settings UI. T027 therefore must create one durable settings authority without pre-implementing those other tasks or creating a parallel UI.

## Decision

### Single settings authority

All operator-exposed settings are defined in one typed schema with:

- stable setting ID;
- group;
- label and description;
- visible control type;
- mutable/read-only status;
- default value;
- value constraints;
- persistence rule;
- reload-restoration rule;
- reset behavior;
- named runtime consumer.

The schema is versioned independently from archive authority. Settings are runtime configuration, not accepted conversation/archive evidence.

### Current groups

The current exposed groups are:

- Acquisition;
- Processing;
- Outputs;
- Archive;
- Logging;
- UI.

Every exposed setting is present exactly once.

### Mutable versus fixed controls

Controls that the frozen product contract permits the user to tune are mutable. Controls whose mutation would contradict a current safety or output invariant remain visible but read-only.

Examples of fixed controls include:

- provider request concurrency = 1, owned by T023;
- required Raw JSON;
- required Normalized JSON;
- required Standard/Full Fidelity Markdown;
- required Standard/Full Fidelity DOCX;
- SHA-256 integrity baseline;
- required forensic logging baseline;
- capability-derived portable path profile;
- rejected-candidate preservation;
- content-free privacy diagnostics until T029 governs additional modes.

This avoids presenting a UI switch that cannot safely affect runtime.

### Persistence

Settings persistence is abstracted by a small port. The browser adapter uses the key:

`chatgpt-backup-manager.settings`

The persisted form stores only non-default mutable overrides. The effective runtime snapshot is reconstructed from schema defaults plus valid overrides.

Browser-local settings persistence is non-authoritative convenience state. It cannot establish accepted archive truth.

### Migration

Schema version 1 is the current settings envelope.

A legacy version-0 envelope containing flat values migrates to version 1. Unknown/dead keys are dropped during migration. The rewritten v1 envelope contains only valid non-default mutable overrides.

Invalid JSON, unsupported future versions, invalid values, or immutable contradictions recover to effective defaults without overwriting the incompatible original persisted evidence merely to hide the incompatibility.

### Reset

Each mutable setting resets to its schema default. Reset-all removes the persisted envelope and restores all defaults.

Read-only controls already equal their contract default and therefore need no persisted override.

### Effective values and controls

T027 exposes semantic control descriptors containing the visible control type, current effective value, default, constraints, persistence, reload, reset, and runtime-consumer metadata.

This is the control-model authority used by deterministic tests. T042 later renders these same descriptors into the foreground manager. T027 does not introduce a second rendered UI.

### Runtime binding

The settings snapshot compiles into one typed RuntimeSettings object.

Current concrete bindings include:

- scan-scope policy;
- T023 provider concurrency invariant;
- T057 local-processing Worker concurrency;
- attachment-parent inheritance;
- Project Source selection policy;
- output baseline;
- post-run verification policy;
- logging verbosity/filter policy;
- UI density/log-pane/auto-scroll/reduced-motion policy.

Spacing/jitter/timeouts and retry budget values are already typed runtime policy fields so T024/T025 consume the same settings authority when those tasks land. They are not independently redefined by those tasks.

### Defaults

Plan-defined defaults are preserved where specified:

- provider concurrency 1;
- request spacing 2000 ms;
- jitter maximum 1000 ms;
- immediate retries 2;
- late retry rounds 1;
- inventory timeout 90 s;
- conversation timeout 180 s;
- file timeout 300 s;
- local Worker concurrency 2, bounded to 4.

Buffer defaults are implementation defaults only:

- 16 queued items;
- 64 MiB queued bytes.

They remain user-tunable within conservative finite bounds and do not alter product semantics.

## Consequences

- no exposed setting can exist without a runtime binding;
- rendered UI can be added later without inventing a second settings model;
- fixed safety/output invariants cannot be contradicted through persisted UI state;
- reload restores actual effective values, not stale display-only values;
- dead historical keys are removed by migration;
- future/corrupt storage cannot silently become authority;
- downstream scheduler/retry/UI/logging tasks consume one configuration source.

## Validation

T027 qualification iterates every mutable setting through:

1. control change;
2. persistence write;
3. store reconstruction/reload;
4. restored control/current value;
5. RuntimeSettings compilation;
6. runtime consumer readback;
7. reset;
8. second reload to the default.

Additional tests prove:

- every SettingId has exactly one schema definition and runtime binding;
- every exposed control is visible and persistent;
- fixed controls reject mutation;
- T023 provider concurrency remains one;
- T057 Worker concurrency changes through settings;
- attachment/Project Source selection policy changes through settings;
- live-log filters change through settings;
- v0 migration removes dead keys;
- corrupt/future persisted settings recover defaults without rewriting the evidence;
- reset-all removes persistence;
- the production Web Storage adapter survives store reconstruction.

Live automated/programmatic ChatGPT acquisition remains disabled.
