# ADR-0001: T001 Build and Source Baseline

Status: Accepted

## Context

The pre-implementation lifecycle passed through Analyze before source creation.
T001 initializes a greenfield implementation and must not copy or mechanically
port the legacy userscript.

## Stable requirements

- REQ-ARCH-001
- REQ-ARCH-002
- REQ-ARCH-003
- REQ-SEC-004
- REQ-INT-009
- REQ-RSCH-004
- REQ-RSCH-005

## Decision

- Use strict TypeScript targeting ES2022.
- Use Node.js 24.21.0 as the initial build/test LTS baseline.
- Use a deterministic esbuild-based userscript bundle.
- Keep runtime dependencies locally installed and exact-version pinned in the
  npm lockfile rather than loading archive-critical code from a CDN.
- Initialize an inert userscript bootstrap with live acquisition hard-disabled.
- Generate the first exact dependency lock on GitHub's runner and verify the
  scaffold before opening the implementation PR.
- Keep the user's personal ChatGPT account outside ordinary qualification.

## Consequences

The initial bundle intentionally contains no backup behavior. Subsequent tasks
add product behavior only through their dependency-ordered REQ-* scope.

A change to an archive-critical dependency/version later activates the project's
dependency revalidation rule and invalidates affected qualification evidence
until the applicable gates are rerun.

## Validation

T001 passes only when typecheck, unit tests, deterministic bundle generation and
scaffold verification pass from the pinned lockfile.
