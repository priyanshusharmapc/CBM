# P13 release-verification repair report

## Scope and identity

- Branch: `qualification/cbm-3.1-p14-exact-repair`.
- P16 fixes are committed locally on the P14 branch as a successor to base `9591cae38278f6e369bedd8749449cb8ac90497e`, whose parent is `61e30d3cb94a7a4810a921952e7050c0ef0d0364`. The report is included in that local commit. No push, merge, tag, or release was performed.
- P17 L1-L3 hardening is an uncommitted working-tree change on top of `edf5afd48d2e2cd3fba632d4675116002606f246`, pending coordinator review. No commit, push, merge, tag, or release was performed for this change.
- Base tree and `HEAD:./`: `9145cbc6801b3f438244cf98d1c115c359097ffe`.
- The P13 audit and the independent P14 Sonnet review report prepared in the coordinator's temporary directory were the inputs. Work is confined to the T055/T054/T049/G-OUT qualification scripts, focused tests, CI script wiring, release docs, and this report. No `src/` runtime, output/archive behavior, UI, credentials, runtime data, historic receipt bytes, or pinned snapshots were changed.
- No receipt from `61e30d3` was copied or reused. All new T054/T055 receipt fixtures are synthetic files created inside disposable temp repositories.

The tracked owner-live file remains a pending sentinel. Owner PASS evidence stays external and is never committed.

## Changes

### F1: T055 binds the T054 release claim to the actual final receipts

- T055 now requires T054 `requiredGates` and `freshPassedGates` to include both `G-OUT` and `G-READER-SCALE`, in addition to `PRODUCTION_ENTRYPOINT`.
- T054 `receiptBindings.gOutSha256` and `receiptBindings.readerScaleSha256` must be valid 64-hex SHA-256 values and must be carried unchanged by T049 under `qualification.dependencyRevalidation.receiptBindings`.
- T049 rejects a T054 release report with missing or malformed receipt bindings instead of emitting release evidence without them.
- T055 generation and `verify-final-candidate` rehash `test-results/g-out/final-candidate-receipt.json` and `test-results/g-reader-scale/receipt.json`. Missing or replaced receipt bytes fail the `t054-release-receipts-current` check in generation and abort verification. The final report stores `t054ReceiptBindings` and `releaseReceiptSha256`; verification requires both to match the current T054 report, T049 evidence, and current receipt bytes.
- Generation and verification also rehash at the end of the run so a receipt changed during convergence or verification fails.
- The temp-repo T055 tests cover missing, partial, malformed, and T049-mismatched bindings; wrong required/fresh gate lists; missing and replaced G-OUT and reader-scale receipts; verification after receipt replacement; and a valid binding set.

### F2: checkpoint G-OUT remains in CI before the final-candidate run

- `ci` now runs `npm run qualification:g-out && npm run qualification:g-out:final && npm run test:revalidation:release:t054`.
- The checkpoint receipt remains `test-results/g-out/receipt.json`; the final-candidate receipt remains the separate `test-results/g-out/final-candidate-receipt.json`. The existing G-OUT test proves the checkpoint bytes are unchanged after a final run.
- Final-candidate mode still requires a clean worktree at start and end. The synthetic G-OUT test exercises dirty-tree rejection, wrong commit/build, late tracked writes, and a successful clean final run. Hosted CI was not run.

### F3: T054 CLI receipt binding has an end-to-end disposable-repo test

- The new test spawns `scripts/qualification-revalidation.mjs --claim release` in a disposable Git repository with a synthetic `dist/`, synthetic policy, and synthetic receipts.
- It covers missing receipts, malformed JSON, checkpoint/wrong-class G-OUT, diagnostic reader-scale, wrong commit, wrong tree, wrong build id, wrong userscript hash for both gates, and valid receipts.
- A valid run must exit 0, report `FRESH`, and set `receiptBindings` to the SHA-256 of the actual receipt bytes. Each invalid case must exit 1, report `STALE`, name the affected gate in `missingFreshGates`, and include the receipt failure.

### F5: owner-evidence read failures are path-free

- `stat` and `readFile` failures in `readOwnerLiveEvidence` now produce the fixed message `T055 owner live evidence must be a readable file outside the checkout`, rather than a Node error containing the absolute path.
- A temp-repo test injects `stat` and `readFile` failures through a Node preload. It reads the failed T055 report and asserts that the absolute owner-evidence path is absent and the fixed message is present.

### F6: owner-live check detail and tests use external evidence

- The successful `owner-live-evidence-valid` detail now says `external owner live evidence verified and bound to the exact candidate and userscript`.
- The old tracked-file `ownerAcceptanceSatisfied` mirror helper was removed. The CI-report tests derive readiness from `releaseDecision`, `ownerLiveQualification`, and the `owner-live-qualification` external-evidence entry, and assert its SHA-256, candidate revision, and userscript hash.

### F7: final-path tamper tests and accurate claims

- Temp-repo tests now modify owner-live bytes after a release-ready report and require `verify-final-candidate` to fail with `does not match the release-ready report`.
- End-to-end final runs reject owner evidence with a wrong `gitRevision` and a wrong `userscriptSha256`.
- The successful report test asserts the new accurate check detail and the external evidence hash.
- Symlink/path-alias assertions are present for a symlink outside the checkout, a symlink inside the checkout pointing out, and an outside symlink resolving into the checkout. They are conditional because this Windows host requires administrator privilege to create file symlinks. The direct inside-checkout path check ran and passed; the symlink branch was not exercised on this host.
- This report replaces the earlier overbroad "external-file tamper checks" wording with the cases above.

### P17 L1: T055 revalidates receipt semantics against the current candidate

- T055 derives the current candidate from `git rev-parse HEAD`, `git rev-parse HEAD:./`, the `PRODUCT_BUILD_ID` embedded in the built userscript, and the current userscript SHA-256.
- Generation and `verify-final-candidate` now apply the core `gOutFinalReceiptFailure` and `readerScaleReceiptFailure` predicates to the current final G-OUT and G-READER-SCALE receipts. The new `t054-release-receipts-candidate` check fails generation when either receipt is not bound to that candidate.
- The temp-repo test rebuilds `dist/chatgpt-backup-manager.user.js` after the receipts are bound while preserving `PRODUCT_BUILD_ID` and the receipt bytes. Generation fails on `t054-release-receipts-candidate` and verification fails with the core userscript-hash message; restoring the userscript makes verification pass again.

### P17 L2: one shared T054 release-state predicate

- `t054ReleaseStateFailure` now owns the T054 claim/state/allowed check, required and fresh gates (`PRODUCTION_ENTRYPOINT`, `G-OUT`, `G-READER-SCALE`), and equality between the T054 fingerprint and T049 `dependencyRevalidation.fingerprint`.
- Generation's `t054-release-freshness` check uses that predicate and still requires the independently recomputed fingerprint to match. `verify-final-candidate` invokes the same predicate before accepting receipt bindings.
- Verify-path tests keep valid receipt bindings while changing T054 to `STALE` and while changing its fingerprint, and require the corresponding state/fingerprint failures.

### P17 L3: non-tautological owner expectations and verify-path tamper cases

- The `ownerReadyFromReport`, `ownerEvidenceMatched`, and `releaseDecisionForOwnerEvidence` helpers were removed. Tests now derive readiness from `evidenceMode` and the independent owner-live entry in `externalEvidence`, rather than from the `ownerLiveQualification` fields they assert.
- The temp-repo test now exercises verification after reader-scale receipt replacement, T049 missing/mismatched receipt bindings, and forged final-report `t054ReceiptBindings` and `releaseReceiptSha256` fields.
- P16 owner-evidence tamper/path tests remain, including symlink-alias cases when the host supports them. CI still runs checkpoint `qualification:g-out` and final `qualification:g-out:final` as separate steps before release T054.

### F4 boundary retained

No per-mode evidence fields, `2xx` minimum, or new nested schema were introduced. The runbook-defined canonical count checks and `archiveVerification.status === "PASS"` check remain as they were. The remaining flexible nested objects and self-attestation limits are listed below.

## Validation

Accepted validation used Node `v24.22.0` at `%TEMP%\cbm-node-24.22.0\extract\node-v24.22.0-win-x64\node.exe`, invoked directly as shown below. The bundled npm is `11.19.1` at `%TEMP%\cbm-node-24.22.0\extract\node-v24.22.0-win-x64\node_modules\npm\bin\npm-cli.js`; the system npm `11.16.0` was not used. Earlier Node `24.18.0` results were discarded and are not counted. No `npm audit fix` was run. The package manifest declares Node `>=24.21.0 <25` and npm `11.19.0`; Node `24.22.0` satisfies the runtime range, and the bundled npm is `11.19.1`. These remain focused script/test results, not release qualification.

The P17 re-run used TypeScript `5.9.3`, ESLint `10.16.0`, and Vitest `5.0.3` from the checkout's `node_modules`.

All six `.mjs` entry points passed `node --check` with exit 0. With `$node` set to the executable above:

```powershell
& $node --check scripts/t055-convergence.mjs
& $node --check scripts/t049-release-evidence.mjs
& $node --check scripts/qualification-revalidation.mjs
& $node --check scripts/qualification-revalidation-core.mjs
& $node --check scripts/g-out-qualification.mjs
& $node --check scripts/reader-scale-qualification.mjs
```

`& $node node_modules/typescript/bin/tsc --noEmit` exited 0.

The focused ESLint command exited 0:

```powershell
& $node node_modules/eslint/bin/eslint.js --max-warnings=0 scripts/g-out-qualification.mjs scripts/qualification-revalidation-core.mjs scripts/qualification-revalidation.mjs scripts/reader-scale-qualification.mjs scripts/t049-release-evidence.mjs scripts/t055-convergence.mjs tests/release/g-out-qualification.test.ts tests/release/t049-release-evidence.test.ts tests/release/t055-convergence.test.ts tests/unit/dependency-revalidation.test.ts
```

Focused Vitest results from the P17 re-run:

| Command | Result |
| --- | --- |
| `& $node node_modules/vitest/vitest.mjs run tests/unit/dependency-revalidation.test.ts --reporter=verbose` | exit 0, 15 passed |
| `& $node node_modules/vitest/vitest.mjs run tests/release/t055-convergence.test.ts -t 'T055 (source governance metadata\|hash-bound convergence predicates\|blocker observation\|owner-live evidence\|qualification modes)' --reporter=verbose` | exit 0, 45 passed, 6 evidence-bound tests excluded |
| `& $node node_modules/vitest/vitest.mjs run tests/release/t049-release-evidence.test.ts -t 'T049 Suite B support-claim predicate' --reporter=verbose` | exit 0, 2 passed, 5 evidence-bound tests excluded |
| `& $node node_modules/vitest/vitest.mjs run tests/release/g-out-qualification.test.ts -t "preserves checkpoint receipts" --reporter=verbose` | exit 0, 1 passed, 1 environment-bound test skipped |

The T055 mode tests ran in both nested and flattened disposable checkout layouts. They exercised valid and invalid T054/T049 receipt bindings, missing/replaced receipt bytes, receipt replacement before verification, a `dist` rebuild whose receipt bytes still matched T054 bindings, verify-time T054 `STALE` and fingerprint mismatch, verify-time T049 binding mismatch, forged final-report binding/hash fields, owner-live tampering after the final report, wrong owner revision/userscript, tracked PASS rejection, injected owner `stat`/`readFile` failures, integration/final mode behavior, clean-tree checks, and unchanged tracked sentinel/fingerprint bytes. The owner-evidence path was absent from successful reports and from the injected-failure reports.

`git diff --check` exited 0.

## Not run locally

- T055's six `T055 final convergence report` tests require current-candidate CI artifacts under `test-results/convergence/t055/`, T049/T054/Suite B evidence, and the built userscript. They were not run under the accepted Node `24.22.0` toolchain. The earlier Node `24.18.0` unfiltered attempt is not counted; it only showed `ENOENT` for the absent CI report. The filtered Node `24.22.0` run above is the applicable synthetic coverage.
- T049's five evidence tests require `test-results/release/t049/`, cross-reader, and Suite B evidence and were not run under the accepted toolchain. The T049 receipt-binding assertion was added to that suite for the next matching CI candidate.
- The full G-OUT browser qualification test requires `CBM_G_OUT_WORKSPACE` and `CBM_G_OUT_SAMPLES` and was not run.
- Symlink/path-alias assertions were not exercised because this Windows host requires administrator privilege for file symlinks.
- No full `npm run ci`, hosted CI, live qualification, release convergence, or release-readiness claim was performed. Final-mode clean-tree behavior is covered only by the synthetic G-OUT test.

## Remaining limits and deferred items

- Owner PASS evidence is self-attested. There is no signature or timestamp field, and binding is to the candidate commit and userscript hash only.
- `canonicalCounts` and `archiveVerification` still tolerate extra nested keys. `archiveVerification` requires `status: "PASS"` but no additional allowlisted fields. Per-run-mode counts are not represented and would require owner/Drive Specify authority.
- `httpStatusClassSummary` still accepts a summary with no `2xx` count, such as only `5xx`. No minimum successful-request count was added under the F4 boundary.
- T055 binds receipt bytes to the T054 report and now also validates receipt semantics against the current candidate; T054 still performs the same semantic validation before it records FRESH. T054 reports, T049 evidence and receipts are gitignored local files and remain forgeable by a local writer.
- The optional F3 build-id equivalence hardening is deferred: `scripts/g-out-qualification.mjs` still mirrors the `esbuild.config.mjs` source-fingerprint algorithm. The required T054 CLI end-to-end test was added without refactoring the build scripts.
- The pre-existing blocker-observation `realpath`/`stat`/`readFile` error path can still expose its absolute path in a console error. F5 scoped the fixed path-free failure messages to owner-live evidence; no blocker-observation change was made.

## Diff summary

The committed changes are confined to `package.json`, `scripts/t055-convergence.mjs`, `scripts/t049-release-evidence.mjs`, the three release test suites, `tests/unit/dependency-revalidation.test.ts`, `docs/DEPENDENCY_REVALIDATION.md`, `docs/RELEASE_PROCESS.md`, `docs/T049_RELEASE_EVIDENCE.md`, `docs/T055_FINAL_CONVERGENCE.md`, and this report. `git diff --check` exited 0 before the commit. No unresolved P13 audit item remains; residual risks are recorded above. No release evidence is claimed here.

The P17 L1-L3 working-tree changes are confined to `scripts/t055-convergence.mjs`, `tests/release/t055-convergence.test.ts`, and this report. `git diff --check` exited 0 after the P17 changes. P17 L1-L3 are addressed; the F4 schema limitations and other deferred hardening remain unchanged.
