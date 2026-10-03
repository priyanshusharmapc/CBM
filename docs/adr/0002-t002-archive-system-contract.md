# ADR-0002: T002 self-describing Archive System contract generator

Status: Accepted after CI validation

## Context

T002 implements REQ-INT-001, REQ-INT-006, REQ-HAR-001, REQ-HAR-002, REQ-HAR-005, and REQ-HAR-006.

The archive must be understandable by a fresh external harness pointed only at archive root. The filesystem adapter is owned by T056 and the executable SQLite schema is owned by T011, so T002 must not bypass either task.

## Decision

Implement T002 as a pure deterministic TypeScript artifact generator.

The generator emits exactly 20 versioned `Archive System/` artifacts:

- human bootstrap/contract guides;
- machine-readable contract, schema catalog, source lineage, and source register;
- JSON schemas for the contract, source register, and revision-bound semantic writes;
- product-local adaptations of the three private governing methodologies.

T002 performs no filesystem mutation, provider acquisition, network access, SQLite writes, or browser-private persistence.

T056 will safely materialize these generated artifacts into the user-selected archive root. T011 will implement the canonical executable SQLite schema/migrations while remaining subordinate to the T002 ownership/authority contract.

## Source lineage

The three bundled methodology adaptations are bound to exact Google Drive source IDs and revision IDs. Selected implementation references are bound to the exact npm versions already pinned by T001 where applicable. Unpinned external methodology references are marked as requiring an exact pin before direct reuse.

## Validation

The contract test treats the generated artifact collection as a fresh archive-root view and bootstraps authority, ownership, R0-R4 semantics, work states, safe-write rules, required paths, and live-acquisition status from the emitted files without chat context.

## Consequences

- Archive bootstrap knowledge becomes portable and product-local.
- The deterministic/semantic ownership boundary is machine-readable.
- Filesystem and SQLite implementation details remain in their owning later tasks.
- Live automated/programmatic ChatGPT acquisition remains disabled.

## Evidence

- PR: #5
- implementation commit: `641234ffaccba1f5f25cd9ba46043c523619184f`
- GitHub Actions run: `37128220006`
- verify job: `111217816555`
- result: success
- validated: pinned install, TypeScript typecheck, all Vitest tests, deterministic userscript build, and T001 scaffold/no-network verification
