# T049 Release Evidence and Cross-Reader Qualification

T049 does not itself authorize a release. It produces the exact-source evidence package consumed by T055 final convergence.

## Exact-source binding

The generated release record binds:

- exact 40-character Git revision;
- SHA-256 and byte length of `package.json`;
- SHA-256 and byte length of `package-lock.json`;
- SHA-256 and byte length of the built userscript;
- archive contract/schema/semantic/source-register versions;
- settings schema version;
- package version.

The release bundle is written to:

`test-results/release/t049/release-evidence.json`

with a deterministic SHA-256 sidecar.

## Qualification sources

The release bundle requires and links:

- T047 Suite A scale evidence, including the largest passing tier;
- T048 Suite B real userscript-manager matrix;
- T050 semantic and rendered visual output evidence;
- T049 cross-reader output evidence;
- T054 release-mode dependency freshness;
- the repository test inventory;
- T038/T039/T040/T041 verifier ownership;
- T028/T029 logger/privacy ownership;
- compliance state and explicit known limitations.

## Cross-reader DOCX qualification

T049 regenerates the T050 adversarial Standard and Full Fidelity DOCX files and then opens/converts both through a real **LibreOffice Writer** headless runtime.

Each DOCX must:

1. convert successfully to PDF;
2. produce a structurally valid non-trivial PDF;
3. convert successfully to plain text through LibreOffice;
4. preserve representative opening, late-prompt, Unicode, citation and—where applicable—Full Fidelity markers.

The evidence records the LibreOffice version and SHA-256 hashes of input DOCX, output PDF and extracted text.

T040 remains the independent package/semantic verifier and T050 remains the rendered readability gate. LibreOffice is an additional cross-reader compatibility smoke, not a replacement for either.

Google Docs compatibility is recorded as **not executed / not claimed**. No compatibility statement is made without an actual import/view run.

## Dependency/license evidence

Every archive-critical dependency listed by T054 is recorded with exact installed version, package-lock integrity, and package-declared license where available. The release evidence also records the T054 release fingerprint, `receiptBindings.gOutSha256`, and `receiptBindings.readerScaleSha256` under `qualification.dependencyRevalidation`.

## Release decision

T049 can only emit:

`QUALIFIED_FOR_T055_CONVERGENCE_ONLY`

T055 is the sole final convergence/release-readiness authority.

## Known limitations carried into T055

- live automated/programmatic ChatGPT acquisition remains implementation-blocked;
- only Chromium + Violentmonkey 2.49.0 is browser/manager-qualified;
- other matrix rows are explicitly not supported;
- Google Docs cross-reader behavior is not claimed;
- the first release remains private/internal and no public release number is invented.
