# ADR-0024: Manual Resume with no automatic remote restart

Status: Accepted

## Context

T022 implements REQ-PROD-005, REQ-API-009, and REQ-API-010.

The product must recover interrupted work after browser/process restart without silently restarting provider-facing activity. The archive already persists run and per-conversation state in the canonical T011 SQLite index. T021 defines one canonical workflow engine, and T057 separates local deterministic processing from provider acquisition.

The baseline explicitly excludes scheduled automatic remote acquisition and automatic remote Resume after restart.

## Decision

### Canonical resumability source

T022 does not introduce a resume database or browser-cache authority.

It detects resumable state from the existing canonical SQLite:

- `runs`;
- `run_items`;
- related transaction/verification/problem evidence;
- current archive-index health.

Only open T021 workflow-mode runs with `ended_at IS NULL` are projected as resumable. Foreign/non-T021 run modes are not treated as T022 workflow resumes.

The projection retains:

- prior run ID;
- mode and run status;
- start and latest observed activity;
- raw scope JSON;
- settings fingerprint;
- archive base/final generation fields;
- summary/forensic paths when present;
- per-conversation status, candidate class, attempt count, error and commit ID;
- completed/failed/pending counts;
- destination when safely recoverable from known scope keys;
- current archive health.

Detection is read-only and does not mutate the run, items, transactions, index, or archive files.

### Startup/reload policy

Every startup/reload resumability projection has remote admission:

`BLOCKED_UNTIL_EXPLICIT_USER_ACTION`

Discovering resumable state is not permission to perform remote work.

No T022 startup API accepts a remote-request callback or network adapter.

### Explicit user command

Manual Resume authorization requires all of:

- action = Resume;
- origin = `foreground-user`;
- exact resumable run ID;
- non-empty interaction ID;
- non-empty issued-at value;
- healthy archive validation.

Startup, reload, automatic, scheduled, background, or other origins fail closed.

### Run-bound authorization

A successful explicit Resume produces an in-memory authorization bound to the same run ID and lineage.

The authorization:

- preserves the same run ID as lineage;
- preserves the same settings fingerprint and scope JSON;
- records local-safe-state preservation;
- is explicitly `scheduled: false`;
- is explicitly `automatic: false`;
- advertises remote admission as `EXPLICIT_FOREGROUND_USER_ACTION`.

A module-private runtime brand prevents an arbitrary plain persisted object from passing the scheduler-facing authorization assertion merely by copying public field names.

This is an application-level user-intent guard, not a cryptographic authentication token.

### Scheduler ownership

T022 does not implement remote request admission itself.

T023 remains the owner of the central Request Scheduler. T023 and later provider adapters may require a valid T022 manual-resume authorization before admitting remote work for an interrupted run.

The separate live-acquisition compliance gate remains in force regardless of manual user intent.

### Local-safe state

Detection and authorization do not clear or rewrite already-safe local work.

Completed commit IDs, failed attempts, pending items, run lineage, settings fingerprint and scope remain visible so later orchestration can resume from canonical state rather than starting a second unrelated run.

## Consequences

- reload/startup can show a Resume card without sending a provider request;
- a scheduled/background trigger cannot use the supported T022 API to authorize remote resume;
- run lineage survives restart;
- browser cache is not required for resumability;
- portable SQLite reload reconstructs the same resumable projection;
- archive-health failure blocks authorization rather than risking remote continuation against invalid local authority;
- T023 can consume one clear, run-bound manual intent signal;
- no provider/network implementation is introduced by T022.

## Boundaries

T022 does not:

- implement the T023 central request scheduler;
- execute provider/network requests;
- create scheduled backup behavior;
- automatically resume after reload/startup;
- bypass T021 workflow semantics;
- alter T006 transaction authority;
- alter T011 index authority;
- change the live-acquisition compliance gate.

## Validation

Qualification must prove:

- an interrupted/open T021 run is detected after startup;
- ended runs are not resumable;
- non-T021 run modes are not T022 resumable workflows;
- detection is read-only;
- prior run ID, settings, scope, attempts, commit IDs and completed/failed/pending counts survive;
- current archive health is included;
- latest activity derives from persisted run-related evidence;
- portable SQLite export/reload reconstructs the same resumable lineage without browser cache;
- startup/reload/automatic/scheduled/background origins cannot authorize remote resume;
- explicit foreground-user Resume preserves the same run lineage;
- a forged plain authorization fails;
- run-ID mismatch fails;
- invalid archive health fails;
- Archive System human/machine contracts publish the same no-auto-resume rule;
- repository CI passes.

Live automated/programmatic ChatGPT acquisition remains disabled.
