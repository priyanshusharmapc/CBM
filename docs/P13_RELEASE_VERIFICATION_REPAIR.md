# P13 release-verification repair report

## Scope and identity

- Branch: `qualification/cbm-3.1-p14-exact-repair`.
- Child HEAD: `61e30d3cb94a7a4810a921952e7050c0ef0d0364`.
- Child tree and `HEAD:./`: `4d444ef12f351796fc6eff270068530ab27b4b50`.
- Baseline build identity from the supplied verified package record: `3.1.0+src.65418998957f`. No production build or qualification evidence was regenerated.
- Work is confined to the T055/T054/G-OUT/T049 release-verification scripts, focused tests, policy/manifest, release docs, and this report. No `src/` runtime, output/archive behavior, UI, credentials, runtime data, historic receipt bytes, or pinned snapshots were changed. No live backup, push, merge, tag, publication, or release action was performed.

The P13 audit was treated as evidence to validate. The implementation keeps the tracked owner-live file as a pending sentinel, moves owner PASS evidence to an external file, and prevents release readiness from depending on a self-referential tracked HEAD binding.

## Changes

- T055 now requires a tracked pending sentinel, accepts only sanitized external owner-live PASS evidence outside the checkout, and binds that evidence to the exact candidate commit and built userscript SHA-256. It checks schema/unknown fields, all three run modes, success state, safety flags, `archiveVerification.status === "PASS"`, runbook-consistent `canonicalCounts`, and recognized HTTP status classes with non-negative safe-integer counts. Integration mode remains `LIVE_BACKUP_RESTORATION_IN_PROGRESS` even when external owner evidence is valid; only `FINAL_CANDIDATE` can emit `PRIVATE_INTERNAL_RELEASE_READY`. Reports retain evidence role, SHA-256, candidate commit, and userscript hash, not the absolute owner-live path.
- T054 release freshness now reads the actual final G-OUT receipt and G-READER-SCALE receipt. Missing, checkpoint-class, dirty, stale, wrong-commit, wrong-tree, wrong-build, or wrong-userscript-hash evidence forces `STALE`, adds the affected gate to `missingFreshGates`, and exits nonzero. Accepted receipt hashes are recorded in `receiptBindings`.
- G-OUT has a `qualification:g-out:final` entry point that resolves the current HEAD and computes the same deterministic build id as the esbuild configuration. The explicit `--final-candidate <commit> <build-id>` form remains supported. Reader-scale receipts now record `sourceTree`, `buildId`, and `userscriptSha256`.
- The public blocker repository is `priyanshusharmapc/CBM`. The T049 limitation text no longer treats repository visibility as the release-authorization decision.
- G-OUT/T054/T055 instructions now use the flattened package root rather than a nonexistent `source/` directory. Nested package layouts remain supported.

## Validation

Toolchain: Node `v24.22.0` from `%TEMP%\cbm-node-24.22.0\extract\node-v24.22.0-win-x64\node.exe`; the available npm was `11.19.1`. The package manifest pins npm `11.19.0`. Commands were run from the package root with `$node` denoting the Node executable above.

All six modified `.mjs` entry points passed `node --check` with exit 0:

```text
node --check scripts/t055-convergence.mjs
node --check scripts/t049-release-evidence.mjs
node --check scripts/qualification-revalidation.mjs
node --check scripts/qualification-revalidation-core.mjs
node --check scripts/g-out-qualification.mjs
node --check scripts/reader-scale-qualification.mjs
```

`& $node node_modules/typescript/bin/tsc --noEmit` exited 0.

The coordinator separately ran the focused ESLint pass with the same Node executable and reported exit 0. The ESLint configuration excluded `*.d.mts`, Markdown, and JSON:

```text
& $node node_modules/eslint/bin/eslint.js --max-warnings=0 scripts/g-out-qualification.mjs scripts/qualification-revalidation-core.mjs scripts/qualification-revalidation.mjs scripts/reader-scale-qualification.mjs scripts/t049-release-evidence.mjs scripts/t055-convergence.mjs tests/release/g-out-qualification.test.ts tests/release/t049-release-evidence.test.ts tests/release/t055-convergence.test.ts tests/unit/dependency-revalidation.test.ts
```

Focused Vitest results, all exit 0:

| Suite command | Result |
| --- | --- |
| `& $node node_modules/vitest/vitest.mjs run tests/unit/dependency-revalidation.test.ts --reporter=verbose` | 14 passed |
| `& $node node_modules/vitest/vitest.mjs run tests/release/t055-convergence.test.ts -t 'T055 (source governance metadata\|hash-bound convergence predicates\|blocker observation\|owner-live evidence\|qualification modes)' --reporter=verbose` | 45 passed, 6 skipped |
| `& $node node_modules/vitest/vitest.mjs run tests/release/t049-release-evidence.test.ts -t 'T049 Suite B support-claim predicate' --reporter=verbose` | 2 passed, 5 skipped |
| `& $node node_modules/vitest/vitest.mjs run tests/release/g-out-qualification.test.ts --reporter=verbose` | 1 passed, 1 skipped |

The T055 run covered the public blocker identity, owner-live schema/safety/count/HTTP validation, tracked-PASS rejection, final-candidate-only readiness, external-file tamper checks, nested/flattened layouts, and integration/final mode behavior. The valid external owner fixture existed only in a disposable temp repo. It proved the checkout stayed clean, the tracked sentinel bytes stayed unchanged, the T054 fingerprint stayed unchanged, and reports did not contain the owner-live path.

The G-OUT run proved the final receipt is rejected for dirty trees, wrong commit, wrong build id, a late tracked write, and a supplied build id inconsistent with `package.json` plus `src/`. It also proved checkpoint bytes are preserved and that omitting the build id computes it.

## Not run locally

The following evidence-bound tests were not run because this isolated checkout has no CI-generated `test-results/` or `dist/` artifacts for the changed candidate:

- T055 final-convergence-report tests (6 skipped) require `test-results/convergence/t055/`, T049/T054/Suite B evidence, and the built userscript.
- T049 release-evidence tests (5 skipped) require `test-results/release/t049/`, `test-results/cross-reader/`, and Suite B evidence.
- The full G-OUT browser qualification test (1 skipped) requires the `CBM_G_OUT_WORKSPACE` and `CBM_G_OUT_SAMPLES` qualification environment.

No receipt from `61e30d3` was copied or reused. Candidate-bound receipts must be regenerated after integration. No full `npm run ci`, live qualification, release convergence, or release-readiness claim was performed.

## Diff summary

18 tracked files changed: 860 insertions and 78 deletions, plus this report. The applied bytes for those 18 files match the coordinator-approved disposable proposal exactly. `git diff --check` exited 0. No unresolved audit disagreement was found. The remaining work is integration-time regeneration and review of candidate-bound evidence; this report is not release evidence.
