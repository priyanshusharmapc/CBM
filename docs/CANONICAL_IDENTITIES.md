# Canonical Identity Model

T003 implements canonical Project, conversation, and Project Source identities independently from filesystem path, display name, producer identity, or browser-private state.

## Stable requirements

- REQ-ARCH-004
- REQ-ARCH-005
- REQ-ARCH-006
- REQ-INT-003
- REQ-INT-004

## Model

Canonical kinds:

- `project`
- `conversation`
- `project-source`

The ID value is supplied as the explicit source/canonical identity. Empty or whitespace-only IDs are rejected.

The implementation does not derive identity from:

- display name/title;
- filesystem path;
- producer name;
- browser-local cache key;
- directory handle;
- local storage.

## Producer-neutral acceptance boundary

Producer provenance is audit information. Two observations with the same canonical kind and ID refer to the same canonical object even when produced by different conforming producers.

This module does not itself accept archive mutations. Contract conformance, deterministic comparison, verification, and transaction promotion remain required by their owning tasks.

## Reorganization

If the same canonical identity is observed at a different archive-relative path, T003 classifies the observation as `same-object-reorganized`.

A different canonical identity at the same path is a different object, not a reorganization.

## Browser-local state

Browser-local hints can be discarded entirely without changing canonical identity or the accepted-authority object key.

## Machine contract

The T002-generated `Archive System/archive-contract.json` now states the same identity invariants, so a fresh harness can recover them without prior chat context.
