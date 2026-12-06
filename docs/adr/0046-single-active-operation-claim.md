# ADR-0046: One active operation per manager, owned by a claim

Status: Accepted (UI branch decision, 2026-12-06; release-blocker pass)

## Context

The archive already allows one active run per archive across tabs, windows and profiles through the run lease (`src/archive/run-lease.ts`, a Web Lock plus a durable lease file). Inside one manager, "an operation is active" was the plain `running` flag. A backup run only set `running` after it had obtained the lease, and the lease request is asynchronous. While a run waited for the lease, a Scan could start (`scanLiveInventory` checks `running`, which was still false) and reach "N found" while the run was pending. A run whose user pressed Stop during that wait could also still start after the grant.

## Stable requirements

- REQ-INT-007 (single active run per archive) and REQ-PROD-005 / REQ-API-009 (no background or automatic acquisition; foreground user action only). No stable requirement text changes.

## Decision

1. `running` is owned by an `ActiveOperationClaim`. `claimActiveOperation()` re-checks `destroyed` and `running`, takes the slot, and creates the settlement promise in one synchronous step. `releaseActiveOperation(claim)` frees the slot only when that claim still owns it, so a refused, stopped or finished attempt can never clear another operation's slot.
2. A backup run claims the slot after the user confirmed the review and the route/preflight checks passed, and before it changes any shared run state or awaits the archive lease. The bar and status therefore show the run while it waits, and the status says it is waiting for the archive run lease and that no ChatGPT request has been made yet.
3. Release happens exactly once on every path: lease refused, lock request failed, Stop or destroy before the grant, and the normal `finally`.
4. After a grant the run checks `stopRequested` and `destroyed` before writing lineage or starting source requests. If either is set it releases the lease and the claim, writes no run row or run directory, makes no provider request, and reports "Stopped before the backup started. Nothing was changed."
5. A Scan (or any other operation that checks `running`) started while a run holds the claim is refused without a request and without touching the run's state. Nothing retries automatically.
6. The lease module, the request scheduler and `scanLiveInventory` are unchanged. Scan, derived outputs and Refresh outputs keep their own `running` guards and use `beginActiveOperation()` / `endActiveOperation()`, which now record a claim so a later release still resolves the settlement promise.

## Alternatives

- Hold a separate "lease pending" flag: rejected, it duplicates `running` and leaves a second flag to keep consistent.
- Acquire the lease before showing any run state: rejected, the user would see no feedback during a long lock wait.
- Make Scan wait for the run: rejected, it is a background acquisition the user did not request.

## Consequences

- A Scan clicked during a pending lease does nothing visible except that the run keeps its bar; the status line explains the wait.
- The Stop semantics of a started run are unchanged. Stop before the grant now guarantees that nothing starts.

## Validation

Browser tests in `tests/browser/production-entrypoint.spec.ts` ("lease pending: ..."): a refused Scan with no inventory request, delayed grant yields exactly one run row and the expected detail requests, Stop during the hold then a grant creates no run row, directory or provider request and releases the lock, a throwing lock request leaves no busy state, and a table-driven check for Full Export, Incremental Sync, Current Thread and Resume. The baseline behavior of the Stop case (a CANCELLED run row created after Stop, no provider request) was recorded before the fix.

## Supersedes / superseded by

None.

## Amendment: derived/refresh claims and the pre-lease window (review conditions)

- Derived outputs and Refresh outputs now take their claim with `claimActiveOperation()` after their own lease is granted. If another operation already owns the slot, they release that lease without mutation and report that another operation is running. They release only their own claim in `finally`. This closes an interleaving where a granted derived/refresh lease overwrote a pending run's claim and settlement promise.
- A synchronous exception between a run's claim and the lease hand-off is caught by the `executeMode` wrapper, which releases the held lease and the claim only if that claim still owns the slot, then rethrows.
- While a run only waits for its lease, Stop reports "Stopping before the backup starts. No ChatGPT request has been made." The Stop dialog and Stop semantics are unchanged.
