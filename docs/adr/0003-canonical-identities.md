# ADR-0003: Canonical identities are path- and producer-independent

Status: Accepted after CI validation

## Context

T003 implements:

- REQ-ARCH-004
- REQ-ARCH-005
- REQ-ARCH-006
- REQ-INT-003
- REQ-INT-004

The Data Model defines `project_id`, `conversation_id`, and `source_id` as primary identities and explicitly states that IDs are source/canonical identities rather than display names. Paths are separate fields. Producer identity is provenance/audit information.

## Decision

Implement a small `src/domain/identity.ts` domain layer with:

- branded non-empty Project, conversation, and Project Source IDs;
- explicit canonical identity kinds;
- producer provenance kept separate from identity;
- optional browser-local hints kept separate from identity;
- equality based only on canonical kind + canonical ID;
- identity-backed path reorganization classification;
- an explicit operation proving browser-local-state loss does not change accepted authority identity.

The domain layer does not derive an ID from display names, paths, browser caches, or producer names.

T003 also extends the generated machine Archive Contract with explicit canonical identity rules while preserving the T002 20-artifact set.

## Non-goals

T003 does not:

- allocate filesystem paths or sanitize titles; T004 owns that;
- derive attachment fallback identity; that remains separately governed;
- perform candidate acceptance or transactional promotion; later tasks own that;
- decide remote-missing retention; T018 owns anti-downgrade/reconciliation behavior;
- write SQLite rows; T011 owns executable index persistence.

## Consequences

- A path move can be classified as reorganization of the same canonical object.
- Browser and harness producers can reference the same object without creating producer-specific authority classes.
- Browser-private state can be lost without changing archive identity.
- Provenance remains auditable while accepted authority stays contract-governed.

## Evidence

- PR: #6
- implementation commit: `68dade5467415b9eefeb0d76430295a2709eaadb`
- GitHub Actions run: `37129155815`
- verify job: `111220601246`
- result: success
- validated: pinned install, TypeScript typecheck, all existing and T003 tests, deterministic userscript build, and scaffold/no-network verification
