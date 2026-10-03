# Requirement Traceability

## Stable requirement identity

The canonical product baseline contains 197 unique stable `REQ-*` definitions.

The registry is maintained in Google Drive.

GitHub must reference, not fork, those requirement identities.

## Trace chain

Future implementation should support:

```text
REQ-*
  -> Checklist finding/disposition
  -> Task ID
  -> Issue/PR
  -> code/module
  -> tests
  -> validation evidence
  -> release claim
```

## Pull requests

Every behavior-changing implementation PR should list applicable stable requirement IDs.

## Tests

Tests should reference the requirement or contract they prove.

Example naming metadata may include:

```text
REQ-ARCH-017
REQ-TEST-023
```

## Missing requirement

If desired behavior has no stable requirement:

- do not invent a GitHub-only requirement;
- reopen the appropriate Drive governance stage;
- assign a stable identity there;
- then update downstream tasks/implementation.

## Conflicts

If a requirement appears impossible, contradictory or unsafe:

- stop the affected implementation;
- open a tracked issue;
- preserve evidence;
- reconcile through Drive governance;
- update downstream artifacts afterward.
