# Contributing

This is a private repository. Contributions are limited to authorized collaborators and agents.

## Before contributing

Read:

1. `README.md`
2. `AGENTS.md`
3. `STATUS.md`
4. `docs/DRIVE_GITHUB_AUTHORITY.md`
5. `docs/DEVELOPMENT_LIFECYCLE.md`

Confirm the current lifecycle gate before creating implementation source.

## Branch naming

Use descriptive branches:

- `docs/<topic>`
- `chore/<topic>`
- `fix/<topic>`
- `feat/<topic>`
- `test/<topic>`
- `refactor/<topic>`

Substantial implementation should not be committed directly to `main`.

## Requirement traceability

Every implementation PR must identify applicable stable requirement IDs.

Example:

```text
Requirements: REQ-ARCH-017, REQ-TEST-023
```

If no stable requirement authorizes a behavior change, stop and resolve the product decision in the Drive governance workspace first.

## Pull requests

A good PR contains:

- objective;
- requirement IDs;
- files/modules changed;
- risk analysis;
- tests executed;
- evidence;
- recovery/rollback considerations;
- documentation updates;
- unresolved issues.

Use the repository PR template.

## Commits

Prefer coherent commits with imperative subjects.

Examples:

- `docs: establish repository governance foundation`
- `test: add anti-downgrade property fixtures`
- `feat: implement staged conversation transaction state`

Do not use commit messages that claim tests or verification passed when they were not actually executed.

## Tests

When implementation is authorized, new behavior should include tests at the lowest reliable layer plus any required higher-level qualification.

Archive safety, recovery, output verification, security boundaries and contract invariants require evidence beyond ordinary unit tests.

See `docs/TESTING_STRATEGY.md`.

## Documentation

Update docs in the same PR when behavior, interfaces, operational steps or assumptions change.

Implementation-specific decisions belong in `docs/adr/`.

Product behavior changes belong in the canonical Google Drive specification, not only in GitHub docs.

## Security

Never commit:

- credentials;
- session cookies;
- API tokens;
- signed download URLs;
- personal ChatGPT exports;
- real private conversation fixtures;
- sensitive local filesystem paths.

See `SECURITY.md`.

## AI contributions

AI-authored changes are welcome when they follow `AGENTS.md`.

AI agents must preserve human changes, cite requirements, and leave persistent handoff context.
