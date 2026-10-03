# Google Drive and GitHub Authority Split

## Decision

The user selected:

`https://github.com/priyanshusharmapc/ChatGPT-Backup-Manager-Script`

as the canonical implementation repository.

The repository remains private.

## Google Drive remains canonical for

- product requirements;
- stable requirement registry;
- Constitution;
- Specify;
- Clarify;
- Plan;
- Checklist;
- future Tasks and Analyze;
- cross-document lifecycle validation;
- product/architecture governance decisions.

Canonical Drive project root:

`StartupWork / Active Work Code / ChatGPT Backup Manager - Local-First Rebuild`

Drive folder ID:

`1LAJQ7qvIbJJ-idBNP7HCMUo-_IcugSRI`

## GitHub is canonical for

- implementation source;
- dependency manifests and lockfiles;
- build tooling;
- tests;
- implementation ADRs;
- issues;
- pull requests;
- release tags/artifacts;
- implementation-specific documentation.

## Drive 03 Source

Drive `03 Source` must **not** become a second writable codebase.

After source initialization is authorized, its role should be limited to implementation-governance material such as:

- canonical GitHub repository identity;
- branch/release pointers;
- approved commit/release references;
- source-control manifest;
- optional immutable approved snapshots if governance explicitly requires them.

Any future change to this rule should be explicit.

## Conflict rule

If product behavior differs between GitHub and Drive:

- Drive stable requirements own the product behavior;
- GitHub implementation must be reconciled;
- a product change requires the Drive governance process.

If the conflict is purely an implementation mechanism, a repository ADR can resolve it if requirements remain unchanged.
