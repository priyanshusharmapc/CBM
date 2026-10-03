# ADR-0004: Identity-aware archive path planner

Status: Accepted pending CI validation

## Context

T004 implements:

- REQ-ARCH-011
- REQ-ARCH-012
- REQ-ARCH-013
- REQ-ARCH-014
- REQ-INT-005

The canonical specification requires General and Project hierarchy rules, conversation-local Attachments and Revisions, Project Attachments and Project Sources, Windows-safe title handling, exact original-name metadata, attachment prefixes, and full descendant path budgeting before a conversation folder name is committed.

T003 established that canonical identity is independent from path. T004 therefore plans mutable placement without deriving identity from display names or filesystem state.

## Decision

Implement a pure `src/archive/path-planner.ts` domain layer that:

- sanitizes invalid Windows characters to spaces;
- collapses repeated whitespace and trims leading/trailing whitespace;
- removes trailing dots/spaces;
- protects Windows reserved device names with a minimal deterministic underscore prefix;
- uses `_` only when a segment would otherwise become empty;
- keeps exact original titles and filenames in the returned plan for metadata;
- plans General and Project conversation roots;
- plans Project Attachments and Project Sources;
- applies `attachment_` and `project_attachment_` prefixes;
- budgets fixed current outputs, attachment paths, retained revision descendants, rejected-candidate descendants, and collision suffix headroom before allocating a folder name;
- truncates only when required by the supplied filesystem path budget;
- surfaces distinct-identity unsuffixed path collisions but leaves the ten-second decision and Version N allocation to T005;
- remains pure and performs no filesystem mutation.

The planner does not hard-code a platform path-length claim. T056 owns actual filesystem capability detection and supplies `ArchivePathBudget` from the selected archive root and qualified environment.

## Consequences

- Title/path changes remain placement changes, not identity changes.
- Long names are deterministically shortened only enough to keep all required descendants viable.
- The planner can be unit-tested without a browser or filesystem.
- Collision headroom is reserved before T005 decides a true collision.
- The Archive System machine contract now exposes the same hierarchy, sanitization, prefix, history, and budgeting rules to external harnesses.

## Non-goals

T004 does not:

- prompt for or resolve a true collision; T005 owns that;
- write directories/files; T056 owns the filesystem adapter;
- create transaction state; T006 owns promotion;
- create SQLite rows; T011 owns index persistence;
- derive attachment fallback identity; T009 owns attachment identity/storage;
- perform provider acquisition or network access.

## Validation

Required before merge:

- TypeScript typecheck;
- all existing unit/contract tests;
- T004 path-planner unit tests;
- T004 Archive Contract path-rule tests;
- deterministic userscript build;
- existing scaffold/no-network verification.

Live automated/programmatic ChatGPT acquisition remains disabled.
