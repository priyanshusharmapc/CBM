> **OWNER OVERRIDE, 2026-10-05:** Drive directive `1R_rnF6CCURn0PyLH56UF63v5l_NZqLnLvcjRiTNHH0w` supersedes any rule below that required the live client to remain absent. Historical green T055 evidence remains audit evidence, but it cannot authorize READY while signed-in chatgpt.com backup is missing. Current disposition is `LIVE_BACKUP_RESTORATION_IN_PROGRESS`.

# T055 Final Implementation Convergence

T055 is the final implementation fixpoint and the only task allowed to convert the T049 evidence state from `QUALIFIED_FOR_T055_CONVERGENCE_ONLY` into a private/internal release-readiness decision.

## Canonical inputs

T055 consumes two different authorities without merging them:

1. **Google Drive governance authority**
   - 207 stable requirement registry:
     `1K77RMFSPX4DFHLkWXGyMVvaPAUEb272xecio_tPAdu0`
   - 57-task graph:
     `1FKNdtRtV6eEcJV141JcVOBnLjvankvtHYwmCTBYaNUg`

   `qualification/t055-requirement-closure-snapshot.json` records the exact source revisions used by the convergence candidate. It is evidence only, not a replacement specification.

2. **GitHub implementation authority**
   - exact current Git revision;
   - package/lock/userscript hashes;
   - executable implementation and tests;
   - T049 release evidence;
   - T054 release fingerprint;
   - Suite A/B, visual and cross-reader evidence.

## Fixpoint checks

The convergence script fails unless all of the following agree:

- 207 unique stable requirements;
- 57 unique implementation tasks;
- exactly one primary task for every stable requirement;
- zero uncovered or duplicate-primary requirements;
- all 16 explicit mandatory convergence prerequisites exist;
- `qualification/t055-task-acceptance-snapshot.json` contains exactly the 56 prerequisite task IDs and pins the historical T055 closure plus final exact-main hardening evidence;
- T054 release-mode freshness revalidates the unaffected prerequisite implementation against the exact current fingerprint;
- T043/T044/T045, explicitly reopened by the production-entrypoint audit, additionally pass the hash-bound `PRODUCTION_ENTRYPOINT` revalidation gate;
- no recorded open P0/P1 correctness blocker;
- T049 release evidence is bound to the exact current Git HEAD;
- T049 still requires T055 and has not self-authorized release;
- T054 release-mode state is FRESH for the same fingerprint;
- Suite B claims only Chromium + Violentmonkey and all other matrix rows remain explicitly unsupported;
- Suite A largest qualified tier remains 10,000;
- T038/T039/T040/T041 independent verifier chain remains present;
- T028 forensic logging and T029 privacy ownership remain present;
- signed-in live acquisition is implemented and mocked in automated qualification, while owner-authorized exact-build qualification remains the final READY gate;
- personal-account qualification is allowed only with explicit owner authorization; protective-measure bypass remains forbidden;
- archive-critical dependency version/integrity/license evidence remains present;
- repository test inventory includes both T049 and T055 release-verification tests;
- the release process still names T055 as final authority.

## Prerequisite acceptance ledger

`qualification/t055-task-acceptance-snapshot.json` is a structured evidence snapshot, not a replacement for the canonical Google Drive Task Graph. It records the historically accepted 56 prerequisite identities, the exact historical T055 closure evidence, the exact-main post-convergence hardening evidence, and the three prerequisite tasks reopened by the later production-entrypoint audit. Current acceptance is a conjunction of that historical evidence, exact-source T054 freshness, and the production-entrypoint revalidation for T043/T044/T045. T055 never infers acceptance from prose in `STATUS.md`.

## Blocker ledger

`qualification/t055-release-blockers.json` is the tracked policy ledger. Both modes require empty `openP0P1Issues` and `openCorrectnessBlockers` lists in this ledger. T054 fingerprints the ledger as a critical asset. Keep its bytes fixed once the candidate is frozen.

Plain `npm run convergence:t055` is the CI entry point. It reports `evidenceMode: INTEGRATION` and `blockerObservation: NOT_PROVIDED`. Release verification requires `FINAL_CANDIDATE` evidence.

### Final-candidate observation

After freezing the clean candidate and generating its prerequisite receipts, query the full open-issue list for the policy repository. Save the observation JSON at an absolute path outside the Git checkout, such as in a sibling evidence directory. Use this schema:

| Field | Required value |
| --- | --- |
| `schemaVersion` | `1` |
| `repository`, `query` | The policy repository and `repo:<repository> is:issue is:open` |
| `candidateCommit`, `candidateSourceTree` | Full object IDs from `git rev-parse HEAD HEAD:./`, run in the package directory. This resolves the package tree in both the nested layout (`<repo>/source`) and the flattened layout (package at the repository root) |
| `observedAtUtc` | ISO 8601 UTC with seconds and optional milliseconds, recorded at query time |
| `observer` | Name of the connector or tool used |
| `responsePayload` | The connector's received `structuredContent` object containing the full `issues` array |
| `responseSha256` | SHA-256 of the UTF-8 bytes of `stableJson(responsePayload)` from `scripts/qualification-revalidation-core.mjs`. It sorts object keys recursively, preserves array order, and uses compact `JSON.stringify` serialization. This digest identifies the structured connector payload. |
| `resultCount`, `openIssues` | The full issue count and ordered projection of each issue's `number`, `title`, and `labels` as label names |
| `openP0P1Issues`, `openCorrectnessBlockers` | Issue numbers classified by the observer in each blocker category after reviewing the full results, including unlabelled issues |

Confirm that the connector returned the full issue inventory before recording the result. Either nonempty blocker classification fails convergence, and labels identifying P0, P1, or correctness also fail. Unrelated open issues are permissible.

From the package root, generate and verify the report against the same observation. On `priyanshusharmapc/CBM` the package root is the repository root. A nested checkout whose package root is `<repo>/source` remains valid; `HEAD:./` is then that subtree. Do not `cd source` on the flattened public tree.

```sh
npm run convergence:t055 -- --final-candidate <root-commit> --blocker-observation <absolute-path> [--owner-live-evidence <absolute-path>]
npm run convergence:t055 -- --verify-final-candidate <root-commit> --blocker-observation <absolute-path> [--owner-live-evidence <absolute-path>]
```

`--owner-live-evidence` is required only for a release-ready report. It must name a sanitized owner-live PASS file outside the checkout. Verification of a report that remains `LIVE_BACKUP_RESTORATION_IN_PROGRESS` rejects owner-live evidence.

Both commands check the exact root commit, its `HEAD:./` package tree (nested or flattened checkout), and worktree cleanliness at the start and end. The observation must be at or after the commit's committer time, at most 24 hours old, and no later than the current time. The final report stores the SHA-256 of the entire external JSON file and the separate SHA-256 of its structured response payload. The verifier revalidates the observation, rehashes its bytes, and checks the report and its sidecar. Preserve all three files with release evidence. Refresh the observation and rerun convergence and verification if the 24-hour window lapses. If the candidate changes, rerun the prerequisite qualification against the new candidate.

T055 also requires the T054 release report's `requiredGates` and `freshPassedGates` to include `G-OUT` and `G-READER-SCALE`, and requires `receiptBindings.gOutSha256` and `receiptBindings.readerScaleSha256` to be valid SHA-256 values carried unchanged by T049. Both T055 generation and final verification rehash `test-results/g-out/final-candidate-receipt.json` and `test-results/g-reader-scale/receipt.json` and fail when a receipt is missing, unreadable, or differs from the T054 binding. The final report stores the T054 bindings and the observed receipt hashes so the verifier can reject a receipt replaced after T054.

## Output

Integration mode writes:

- `test-results/convergence/t055/t055-convergence.json`
- `test-results/convergence/t055/t055-convergence.sha256`

Final-candidate mode writes `final-candidate-convergence.json` and `final-candidate-convergence.sha256` in the same directory, preserving the integration pair. If a final-candidate run builds a report with failed checks, it writes a uniquely named `final-candidate-convergence-failed-*.json` and matching sidecar. The release verifier reads the successful final-candidate receipt path.

A passing automated-convergence report states `LIVE_BACKUP_RESTORATION_IN_PROGRESS` while `qualification/owner-live-qualification.json` remains the tracked pending sentinel and no external owner-live PASS file is supplied. The tracked sentinel is never replaced with PASS. PASS evidence is a second external JSON file outside the checkout, passed with `--owner-live-evidence`. It uses the existing owner-live schema and must be sanitized, pass all three run modes, and bind `exactSource.gitRevision` to the candidate commit and `exactSource.userscriptSha256` to the built userscript. `archiveVerification.status` must be `PASS`. `canonicalCounts` must contain non-negative integer `selected`, `completed`, `committed`, `unchanged`, and `failed` counts consistent with the owner runbook: at least one selected, every selected conversation completed, zero failed, and `committed + unchanged = completed`. `httpStatusClassSummary` must be present, with only `1xx`, `2xx`, `3xx`, `4xx`, and `5xx` keys and non-negative integer counts.

The report retains the owner-live evidence role, SHA-256, candidate commit, and userscript hash. It does not persist the absolute external path, which can contain a local account name. Verification re-reads the supplied external file and requires its hash to match the report. A tracked PASS fails `owner-live-qualification-record-safe`, including in integration mode, so it cannot create a self-referential HEAD binding. Only a valid external PASS file in `FINAL_CANDIDATE` mode may permit T055 to emit `PRIVATE_INTERNAL_RELEASE_READY`; integration mode remains non-ready even when the external file is valid.

It may **not** authorize a public release or invent a public version number.

## Boundaries retained after PASS

- signed-in live ChatGPT backup is implemented, but READY remains withheld until the owner-authorized exact-build qualification record passes;
- official export/manual input remains fallback-only and Recovery remains local-first;
- only Chromium + Violentmonkey 2.49.0 is browser/userscript-manager qualified;
- other Suite B matrix rows remain not supported;
- Google Docs cross-reader behavior remains not executed/not claimed;
- the first release remains private/internal until an explicit maintainer decision.
