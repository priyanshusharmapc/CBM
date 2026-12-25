# Release Process

No release is currently authorized.

## Current release-program state — 2026-10-18

The active release target is Chrome desktop with Violentmonkey. The current
candidate is userscript version 3.0.0 with build id
3.0.0+src.3c5705a33f45 and SHA-256
CB6C8CDBA9631FF72A9A5E6BAB07AA15D43B8EE74F6A21818CAD5F1DFE45EB71.

The isolated qualification run is green through Suite B. T049 cross-reader
qualification is not complete because LibreOffice is unavailable on the build
host. The owner exact-build/live checks remain deferred. The release program
under RELEASE_PROGRAM is authoritative for the current gate, while the older
sections below remain historical process context.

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
- built-userscript `PRODUCTION_ENTRYPOINT` qualification, hash-bound to the exact userscript artifact, proving the shipped composition reaches T043/T044/T045, exercises expected mocked signed-in ChatGPT session/inventory/detail/asset traffic, rejects unrelated network traffic, and executes all four T021 workflow modes through the canonical engine against a local archive;
- T054 **release-mode** FRESH state including `PRODUCTION_ENTRYPOINT`, `G-OUT`, and `G-READER-SCALE`, with T054 `receiptBindings` carried unchanged in T049;
- dependency/license inventory;
- logger/privacy/compliance status;
- known limitations.

DOCX compatibility evidence includes the existing independent T040 package/Mammoth/docx-preview verification plus real LibreOffice Writer headless conversion of both Standard and Full Fidelity adversarial documents. Google Docs compatibility is not claimed unless a real import/view run is executed.

T049's decision is only `QUALIFIED_FOR_T055_CONVERGENCE_ONLY`. T055 remains mandatory before any release-ready claim.

Release verification requires a passing T055 `FINAL_CANDIDATE` report and its fresh external blocker observation for the same clean candidate. Run the final-candidate verifier before assembling release evidence and preserve the report, sidecar, and observation together. See [T055 Final Implementation Convergence](T055_FINAL_CONVERGENCE.md#final-candidate-observation).

T055 requires `qualification/owner-live-qualification.json` to remain the tracked pending sentinel. Automated convergence may pass while this sentinel is unchanged, but READY must remain withheld. Sanitized owner-authorized `PASS` evidence is a separate external file outside the Git checkout, supplied with `--owner-live-evidence <absolute-path>`. It must be schema-valid, sanitized, and bound to the exact candidate Git revision and built userscript SHA-256, with Current Thread, Incremental Sync, Full Export, success state, archive verification, and HTTP status-class evidence present. `archiveVerification.status` must be `PASS`. `httpStatusClassSummary` must use only `1xx`, `2xx`, `3xx`, `4xx`, and `5xx` keys with non-negative integer counts. `canonicalCounts` must include non-negative integer selected, completed, committed, unchanged, and failed counts, with every selected conversation completed, zero failed, and committed plus unchanged equal to completed. The report retains only the evidence role, hash, candidate commit, and userscript hash, not the absolute external path. A tracked PASS fails closed because committing its own HEAD binding would change the candidate. Credentials, cookies, conversation bodies, and bypass evidence must never be persisted in either record.

T055 must consume structured closure and exact-source qualification evidence. It must not infer implementation closure from prose in `STATUS.md` or any other self-declared status sentence. Production-entrypoint evidence is a mandatory convergence input and must match the exact userscript SHA-256 carried by T049.
