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


## T049 evidence gate

Before T055 may consider release readiness, CI must produce a T049 release-evidence bundle tied to the exact source revision and dependency state.

Mandatory T049 evidence includes:

- exact Git/userscript/package/lock hashes;
- archive/settings schema versions;
- Suite A, Suite B, visual and cross-reader qualification;
- built-userscript `PRODUCTION_ENTRYPOINT` qualification, hash-bound to the exact userscript artifact, proving the shipped composition reaches T043/T044/T045 and executes all four T021 workflow modes through the canonical engine against a local archive: first Full Export commit, identical Incremental Sync, Current Thread, and Recovery, with no live-provider network activity;
- T054 **release-mode** FRESH state including `PRODUCTION_ENTRYPOINT`;
- dependency/license inventory;
- logger/privacy/compliance status;
- known limitations.

DOCX compatibility evidence includes the existing independent T040 package/Mammoth/docx-preview verification plus real LibreOffice Writer headless conversion of both Standard and Full Fidelity adversarial documents. Google Docs compatibility is not claimed unless a real import/view run is executed.

T049's decision is only `QUALIFIED_FOR_T055_CONVERGENCE_ONLY`. T055 remains mandatory before any release-ready claim.

T055 must consume structured closure and exact-source qualification evidence. It must not infer implementation closure from prose in `STATUS.md` or any other self-declared status sentence. Production-entrypoint evidence is a mandatory convergence input and must match the exact userscript SHA-256 carried by T049.
