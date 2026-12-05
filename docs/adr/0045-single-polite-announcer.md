# ADR-0045: One polite announcer and visual-only high-frequency regions

Status: Accepted (UI branch decision, 2026-12-06; coordinator ruling Addendum D.3)

## Context

The manager had several `aria-live="polite"` regions that are rebuilt many times per run: the workflow status line (a 1 Hz ticker during scans), the operational-state card (rebuilt per completed object), the live forensic log and the session activity list. Each rewrite can be read aloud, so a screen-reader user hears a stream of near-identical text.

## Stable requirements

- REQ-TEST-004 (rendered accessibility qualification). No stable requirement text changes. Product Spec 02 section 33 asks for major-state announcements without event flooding.

## Decision

1. Ongoing workflow and major-run phase updates use one polite channel: the static, visually hidden `[data-cbm-status-announcer]` (`role="status"`, `aria-live="polite"`, `aria-atomic="true"`). It stays in the accessibility tree (clip-based hiding, not `display:none` or `aria-hidden`). Low-frequency status regions in other tabs remain unchanged; this decision covers only the high-frequency workflow/status regions listed below.
2. The visible `[data-cbm-workflow-status]` slot stays the single visible status source. It is `aria-live="off"`, about three lines high and scrollable. Its text is always the latest full status.
3. Writes carry a kind. Every `workflowStatus(manager).textContent = ...` write is an event, because the helper clears the progress attributes. Only `setProgressStatus` (scan and run-resolution inventory watchers and the two inventory page callbacks) writes `data-cbm-status-kind="progress"` with phase, count and rate-limited attributes.
4. `src/ui/status-announcer.ts` holds the policy over an injected clock:
   - Event text announces immediately; identical text within 2 s is skipped.
   - At most two distinct events announce immediately inside a 5 s window. Further events are coalesced, and the latest announces after 5 quiet seconds (never later than 15 s after the first coalesced event).
   - Progress announces on phase change and on rate-limit start and end. Count-only changes announce at most once per 15 s. Elapsed seconds and retry countdowns never announce.
   - A busy/idle transition resets all state so the next run announces again.
5. Major run phases come from one observer on the existing `data-cbm-runtime-status` attribute of the operational-state section. "Preparing backup" (`starting`) and "Backup in progress" (`running`) announce once per run. `no-active-run` and `projected` are ignored. Terminal phases are not announced by this feed, because every terminal `renderWorkflowRunState` path (settled, partial, cancelled, failed, terminal-truth) is followed by a workflow-status event write that announces through the same channel.
6. The operational-state, live-log (including the nested `.live-log`) and session-activity regions are `aria-live="off"`. Their visible content and roles are unchanged. `role="log"` is not used, because its implicit polite behavior is inconsistent across screen readers.

## Alternatives

- Strip digits from the status text and compare keys: rejected, it hides real count and phase changes.
- Keep the regions polite and rely on `aria-atomic="false"`: rejected, rebuilding the whole card still announces the additions.
- Per-conversation announcements: rejected, they would reintroduce the flood.

## Consequences

- Sighted behavior is unchanged except the status line is capped at three lines.
- The coalescing rule delays a third distinct event inside 5 s by up to 5 s (the visible slot is never delayed).
- Cooldowns after source resolution (during per-object processing) are not signaled, because no canonical state exposes them. Scan and run-resolution rate limiting announce through the progress channel.

## Validation

- `tests/unit/status-announcer.test.ts` (fake clock).
- `tests/browser/t046-accessibility-responsive.spec.ts`: "U5-A1" and "U5-A2" tests, plus the live-region assertions in the product-surface test.
- `tests/browser/production-entrypoint.spec.ts`: U0/U1 contract and the HTTP 429 progress-attribute assertion.

## Supersedes / superseded by

None.
