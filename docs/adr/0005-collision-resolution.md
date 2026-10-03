# ADR-0005: Deterministic true-collision decision and Version N allocation

Status: Accepted

## Context

T005 implements:

- REQ-ARCH-015
- REQ-UI-011

T004 identifies distinct canonical identities whose requested archive-relative paths collide and reserves suffix headroom. T005 must decide those true collisions without overwriting unrelated accepted objects.

The stable product behavior is:

- same canonical identity at the same path is an update, not a collision;
- a true unrelated collision exposes a ten-second decision window;
- the UI can present safe non-overwriting Version N choices;
- if unanswered at expiry, the next safe non-overwriting Version N path is selected;
- manual/timeout source and resulting path are durable run/collision evidence;
- final Results reports collision count, manual count, automatic count, and exact paths.

Physical SQLite/log persistence remains owned by T011/T028. Foreground DOM rendering remains owned by later UI tasks.

## Decision

Implement a pure src/archive/collision-resolver.ts layer that:

- classifies requested paths as available, same-identity update, or true collision;
- opens an exact 10,000 ms collision decision window only for a true collision;
- exposes a bounded list of safe non-overwriting Version N choices;
- validates manual Version N selections only while the window is open;
- recomputes occupancy at decision time and rejects any now-occupied manual path;
- automatically allocates the smallest safe free Version N at or after timeout;
- fails closed when the reserved suffix/path budget cannot fit a safe version;
- emits immutable persistence-ready collision resolution records;
- produces a deterministic summary for final Results projection.

The resolver appends (Version N) to the planned leaf exactly as reserved by T004.

## Concurrency boundary

The decision window does not reserve a path by itself. T005 therefore rechecks the supplied occupied-path set at final resolution time.

T052 later provides cross-process/tab locking and accepted-base-hash compare-and-swap. T006 later integrates collision resolution into transaction promotion. T011/T028 later persist the record into SQLite/log evidence.

## Consequences

- No unrelated existing object is overwritten.
- Same-identity updates do not enter collision flow.
- Manual and timeout outcomes use the same safe path allocator.
- UI can render the decision-window model without owning collision safety logic.
- External harnesses can recover the same policy from the Archive Contract.

## Validation

Required before merge:

- TypeScript typecheck;
- existing unit/contract tests;
- T005 collision-resolver unit tests;
- T005 Archive Contract tests;
- deterministic userscript build;
- scaffold/no-network verification.

Live automated/programmatic ChatGPT acquisition remains disabled.

## Validation result

GitHub Actions validation passed on run 37133333088, verify job 111232685410.

Two earlier failed runs are retained as engineering evidence:

- run 37133169553 failed TypeScript exact optional-property validation because an undefined optional limit was passed explicitly;
- run 37133228832 passed the new T005 tests but exposed a stale T004 contract assertion that incorrectly pinned the global implementation stage to T004.

Both defects were repaired directly. The final run passed pinned dependency installation, typecheck, all tests, deterministic build, and scaffold/no-network verification.
