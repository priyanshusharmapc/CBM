# Dependency-change revalidation gate (T054)

T054 prevents support or release claims from silently reusing qualification evidence that was produced against a different archive-critical dependency/build/runtime-asset state.

## Fingerprint

The deterministic fingerprint includes:

- Node/npm/package-manager runtime constraints;
- exact versions, lockfile integrity strings and resolved package identities for the archive-critical dependency set;
- SHA-256 and byte length for critical build/runtime source assets and build configuration.

The current policy is stored in `qualification/revalidation-policy.json`.

## Claims

Two claim levels exist:

- **support** requires fresh T046 and T047 qualification whenever the fingerprint has changed or no prior fingerprint exists;
- **release** requires fresh T046, T047, T048 and T050 qualification.

T049 consumes release-mode evidence when assembling the final release record. T055 treats a stale T054 report as a release blocker.

## Evidence lifecycle

Old evidence is never rewritten to appear current. A previous T054 report can be supplied with `--prior`; if any critical version/integrity/hash changes, the report becomes `STALE` until every required gate is supplied as freshly passed.

For G-OUT release evidence, run the following from `source/` with the pinned toolchain on the frozen candidate:

```sh
npm run qualification:g-out -- --final-candidate <full-commit-sha> <expected-build-id>
```

A clean run with the expected commit and build marker, all checks passing, and successful cleanup writes `FINAL_CANDIDATE_VERIFIED` with `evidenceClass` set to `final-candidate` and `finalCandidateRerunRequired` set to `false` in `test-results/g-out/final-candidate-receipt.json`. The receipt binds the commit, `source/` tree, and built artifact hashes. The default command still writes `test-results/g-out/receipt.json` as integration-checkpoint evidence. Use the successful final-candidate receipt when claiming fresh G-OUT evidence for the frozen release in T054.

CI always runs the current support gate after T046/T047 qualification and writes:

`test-results/revalidation/t054-status.json`

This report contains the exact current fingerprint, changed-component list, required gates, fresh gates, missing gates and claim disposition.

## Synthetic repair proof

The unit suite mutates dependency version, lock integrity and runtime-asset hash independently. Each change invalidates old evidence. Supplying only some required gates remains stale; supplying the complete applicable set returns the claim to FRESH.

The gate is local-only and performs no network access.


## Post-convergence policy hardening

PR #121 closes two evidence-freshness gaps. The qualification fingerprint now includes a deterministic `policyDigest` over the policy schema/ID, support gates, release gates, critical dependency set, and critical asset set. Therefore policy-semantic changes invalidate prior evidence even if `policyId` is unchanged. The critical-asset set is also expanded to include transaction/promotion, mutation coordination, filesystem replacement, scheduler/retry, settings persistence/runtime, forensic logging, privacy redaction, operational/selection UI, and local-worker authority modules. Changes to these modules now require fresh qualification evidence under the existing T054 rules.


## Complete maintenance-surface coverage

Post-convergence PRs #124 and #126 strengthened the T054 coverage boundary again. The policy now fingerprints:

- every runtime TypeScript module under `src/`;
- every qualification/release/research/scaffold script under `scripts/`;
- every qualification artifact under `qualification/`;
- the GitHub Actions CI workflow;
- package manifest and lockfile;
- esbuild, Playwright, TypeScript, and Vitest configuration.

Tests enumerate the runtime and qualification/control trees and fail if a future file is missing from the fingerprint policy. Therefore a maintenance change to archive behavior, worker protocol/session/client behavior, verification logic, CI/release logic, or qualification policy cannot silently reuse prior T054 support/release evidence.

At final production commit `f2dcedc9e9062b3b378b6ce9510f5cf2ab939c74`, exact-main CI `37252169155` regenerated both support and release reports as FRESH before T049/T055 acceptance.
