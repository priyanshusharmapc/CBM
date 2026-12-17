# Operational logging

## Purpose

ChatGPT Backup Manager treats observability as part of the product, not as a
developer-only console. Operator actions, provider request lifecycle, signed-in
acquisition, local processing, verification, Archive Index work, durable
problems, and archive runtime activity are projected into an operational
activity journal.

The journal is supplemental evidence. Canonical archive artifacts, the SQLite
Archive Index, T028 run logs, and T030 completion authority remain the
authorities defined by their existing contracts.

## Local storage

After a canonical archive is attached, secret-scrubbed session activity is
persisted inside that archive at:

`_logs/_activity/<session-id>/`

The session directory contains:

- `session.json`, describing the session and storage policy.
- `events/<activity-sequence>.json`, secret-scrubbed bootstrap, pre-run, and post-run events that are not already persisted through an active T028 run logger.

Detailed operational activity always remains local in the selected archive through the lightweight session activity stream. During an active production run, T028 remains the integrity-oriented run journal: explicit canonical run events continue to be written there directly, while the operational journal mirrors only error/fatal activity into T028. This avoids forcing every high-frequency trace event through T028's safe-replace, segment reinspection, hashing, and manifest reconciliation path while preserving full-detail local diagnostics for the UI, harness, and AI analysis. The per-run T028 forensic stream remains at:

`_logs/<run-id>/`

with `Run Summary.md`, `run-manifest.json`, `execution-report.json`, and
one or more `events-NNNN.ndjson` segments.

Run-log pruning is off by default and controlled by the Run log retention
setting. The product contract sets a minimum recent-run visibility floor of
seven runs. The Activity UI queries and displays the seven most recent indexed
runs and their summary and manifest paths. Older run evidence remains local
unless the owner selects a bounded retention option or explicitly removes it.

## Coverage

The operational journal is fed from central boundaries rather than one-off
debug prints:

- manager mount/open/close/focus/tab/stage and generic control activation/change
- archive destination selection and qualification
- archive runtime open/close and canonical index reads/replacements/mutations
- low-level local archive existence checks, directory creation, reads, writes, streaming writes, copies, removals, and equality comparisons, excluding all `_logs/` sink I/O to prevent forensic self-logging feedback loops; logger-level events describe forensic persistence instead
- every Archive Index worker request success/failure
- inventory scan start/completion/failure
- every central remote-request scheduler transition
- retry attempts, HTTP 429 cooldowns, HTTP 5xx retries, late retry rounds, and bounded wait periods
- provider request creation, admission, response, response-body read, JSON parse,
  and thrown request failures
- signed-in conversation acquisition and normalization, including canonical Raw SHA-256 after normalization
- bounded local-processing pool admission, execution, success/failure,
  cancellation, and disposal
- per-object canonical workflow start/settlement
- T038/T039/T040 preliminary verification dispositions and every non-pass check
  with its safe detail
- acceptance blocking and durable-problem persistence
- run forensic finalization, independent forensic verification, and T030
  completion classification

Raw authorization headers, cookies, credentials, bearer tokens, signed URL
credentials, and raw provider bodies are not intentionally logged. Provider
response bodies are represented by status, content metadata, size, and parse outcome without duplicating raw body content; normalized candidates carry the already-computed canonical Raw SHA-256 for correlation. Diagnostic identifiers,
including conversation or project identifiers, may remain in local logs because
they are useful for correlating failures to archive objects. The archive
activity sink passes events through the same secret-redaction transform used by
the forensic logging boundary before writing them to disk. Copy/Export is an
explicit owner action and carries that same diagnostic identifier detail.

## UI and AI/harness access

The Activity tab exposes:

- Current operational activity
- Copy log
- Export NDJSON
- Run forensic log
- Recent run logs

Copy and Export use the secret-scrubbed NDJSON projection.

For an authorized local browser harness, the userscript can expose a read-only
diagnostics object when the page URL contains the explicit opt-in query
parameter `?cbm-debug=diagnostics`:

`window.__CBM_DIAGNOSTICS__`

It provides:

- `version`
- `snapshot()`, returning the secret-scrubbed activity projection
- `ndjson()`, returning secret-scrubbed NDJSON
- `stats()`, returning current activity, durability, and persistence health

The selected archive path for the local session activity store is also exposed
on the Backup Manager host as `data-cbm-activity-log-path`.

The bridge is absent by default. It is intended for a local test harness or a
deliberate troubleshooting session only; it does not become enabled merely
because the manager is mounted. Remove the query parameter before using a
normal ChatGPT page if the page should not expose the bridge.

The in-memory Activity view and harness projection contain the complete combined session stream. The local session activity store is the full-detail operational record; T028 is the bounded integrity journal for canonical run events plus high-severity operational failures. These surfaces are diagnostic/read-only. They do not grant provider
authorization, bypass pacing, mutate the archive, or elevate completion state.

## Retention

`MIN_RETAINED_FORENSIC_RUNS` is seven. The keep-all policy is
`retain-all-no-automatic-pruning-with-seven-run-ui-floor`. Bounded settings use
`retain-newest-{N}-finished-with-seven-run-floor`.

Seven is a guaranteed visibility floor, not a maximum. The active run is never
pruned. Keep-all performs no automatic deletion. When the owner selects a
bounded option, cleanup runs only after the current run has durably finalized
its logger and terminal index state. It considers only old, clean, finalized
runs beyond the selected bound; active, resumable, interrupted, failed,
partial, problem-bearing, and non-HEALTHY logs are always kept. Index run rows
remain intact, and the Recent run logs view marks pruned folders as
`log removed by retention setting`.

Cleanup failures are non-fatal warnings and do not change run completion.

## Activity segment schema 2 (Round 9, BUG-R9-06)

Activity segments are written as NDJSON with `schemaVersion` 2 (`src/logging/activity-segment-compaction.ts`). A successful debug filesystem `-started` event is folded into its matching `-complete` event and written as one compact line `{"s","t","fs","p","d","ss","ms"}` (sequence, time, operation, relative path, data, started sequence, duration ms). Unmatched `-started` events and all other events stay full JSON lines. `session.json` records the storage note. On the owner P3 sample this cut activity logs from 18.86 MB to 7.37 MB (39.1%).

## Project Instructions (Round 9, BUG-R9-01)

When a run includes a project, `<project folder>/Project Instructions.md` holds the project's custom instructions as a fenced text block. If they changed since the last run, the previous version is kept once as `Project Instructions - previous-<sha12>.md`. A `run` activity event records written / unchanged / replaced.
