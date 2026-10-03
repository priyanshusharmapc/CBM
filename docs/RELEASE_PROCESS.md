# Release Process

No release is currently authorized.

## Preconditions for an implementation release

At minimum:

1. Checklist closed.
2. Tasks completed or explicitly dispositioned.
3. Analyze passed.
4. Implementation complete for the claimed scope.
5. Stable requirement traceability complete.
6. Required deterministic tests pass.
7. Crash/recovery gates pass.
8. Output-verification gates pass.
9. Suite A passes.
10. Every claimed Suite B browser/manager pair passes.
11. Visual QA passes.
12. Security/privacy gates pass.
13. Applicable compliance gates pass.
14. No open release-blocking P0/P1 correctness defect.
15. Changelog updated.

## Versioning

Versioning policy will be finalized before the first implementation release.

Until then, do not invent public release numbers.

## Artifacts

Future release artifacts may include:

- packaged userscript;
- checksums;
- release notes;
- compatibility matrix;
- sanitized validation summary.

Do not publish user archives, private fixtures or sensitive logs.

## Private first

The initial release should remain private/internal until maintainers explicitly decide otherwise.
