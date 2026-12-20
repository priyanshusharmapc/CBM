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
- **release** requires fresh T046, T047, T048, T050, production-entrypoint, G-OUT, and G-READER-SCALE qualification.

T049 consumes release-mode evidence when assembling the final release record. T055 treats a stale T054 report as a release blocker.

## Evidence lifecycle

Old evidence is never rewritten to appear current. A previous T054 report can be supplied with `--prior`; if any critical version/integrity/hash changes, the report becomes `STALE` until every required gate is supplied as freshly passed.

For release evidence, run G-OUT from the package root on the clean candidate:

```sh
npm run qualification:g-out:final
```

The alias runs `node scripts/g-out-qualification.mjs --final-candidate`. The script resolves the current HEAD, computes the product build id from `package.json` and every `src/` file with the same algorithm as `esbuild.config.mjs`, rebuilds, and requires the stamped `PRODUCT_BUILD_ID` and supplied optional build id to match. A clean run writes `FINAL_CANDIDATE_VERIFIED`, `evidenceClass: "final-candidate"`, and `finalCandidateRerunRequired: false` to `test-results/g-out/final-candidate-receipt.json`. `sourceTree` is `git rev-parse HEAD:./` from the package root. On this public repository that is `HEAD^{tree}`. On a nested package it is `HEAD:source`. The explicit form `npm run qualification:g-out -- --final-candidate <full-commit-sha> <expected-build-id>` remains available.

The default `npm run qualification:g-out` still writes `test-results/g-out/receipt.json` as integration-checkpoint evidence. CI runs it before `npm run qualification:g-out:final`, so checkpoint CI behavior is preserved and the two receipt paths never collide. The final-candidate step requires a clean worktree and writes the separate `test-results/g-out/final-candidate-receipt.json`. A checkpoint receipt does not satisfy the release claim.

T054 release freshness reads the final G-OUT receipt and the actual `test-results/g-reader-scale/receipt.json`. Both must be `FRESH` evidence for the same commit, package tree, build id, and userscript SHA-256. `scripts/reader-scale-qualification.mjs` records `sourceTree`, `buildId`, and `userscriptSha256` in its acceptance receipt. Missing, stale, diagnostic, dirty, wrong-class, wrong-tree, wrong-build, or wrong-hash receipts add the affected gate to `missingFreshGates`, force `state: "STALE"`, and exit nonzero. The T054 report records the accepted receipt SHA-256 values under `receiptBindings`; T049 copies those bindings into `qualification.dependencyRevalidation.receiptBindings`.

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
