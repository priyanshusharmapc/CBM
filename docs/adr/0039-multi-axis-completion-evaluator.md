# ADR-0039: Multi-axis completion evaluator

Status: Accepted

## Context

T030 implements REQ-COMP-001 through REQ-COMP-006 and REQ-COMP-008 after T006, T011, T019, T020, T028, and T038 are on main. T021 already reports orchestration facts and explicitly leaves final completion unclassified. T038 reports an independent core verification result and does not evaluate completion.

The Plan's shared outcome evaluator is one authority. Renderer success is not verifier success. Markdown parser fidelity is T039. DOCX package verification is T040. Those verifiers are not implemented.

## Stable requirements

- REQ-COMP-001
- REQ-COMP-002
- REQ-COMP-003
- REQ-COMP-004
- REQ-COMP-005
- REQ-COMP-006
- REQ-COMP-008

REQ-COMP-007 remains T006. T030 does not reopen transaction promotion.

## Decision

`src/application/completion-evaluator.ts` is the only final completion authority. T021 keeps `finalCompletionClassified = false`. A workflow report that claims classification is rejected.

The evaluator computes separate axes for source/content, assets, required-output presence, the T038 verifier, logger health, the T020 problem registry, T006 transaction state, and T011 index validation. Filesystem health and catalog/manifest integrity are additional whole-run dimensions required by REQ-COMP-003. They are not folded into the other axes.

Source completeness and content completeness stay independently visible inside the source/content axis. Renderer success cannot change source state. A T038 result that says completeness passed cannot upgrade a partial, unknown, or non-`structured-complete` source.

Output presence is not Markdown fidelity and not DOCX package verification. The output and verifier axes hard-code T039 and T040 as not implemented and never claim their success. T038 is an input axis. Its pass result is necessary for clean completion and is not treated as T039 or T040.

Producer `verificationStatus` is ignored. It cannot create verifier success when the T038 result is missing or not a clean pass.

Clean completion requires every selected conversation, attachment, Project Source, required output, and verification requirement to have exactly one terminal class, and that class must be `complete`, with no blocking axis. Pending, retry-wait, partial, missing-asset, unresolved problem, unresolved HTTP 500, and logger-failed evidence cannot produce a clean-complete headline.

The durable report is `_logs/<run-id>/execution-report.json`, beside the T028 forensic summary and manifest. The path helper lives with the forensic logger so log layout stays one authority. The report records run identity, mode, scope, increment/unchanged/repair/rejected accounting, collision decisions, problem/HTTP 500 visibility, axis state, and the forensic-log locator. It is written through the existing filesystem adapter and read back before it is accepted.

No schema migration and no dependency are added. Problem, logger, transaction, and index modules expose projection helpers used by this evaluator. They do not become competing completion authorities.

## Alternatives

- Let T021 set `finalCompletionClassified` when its loop ends. Rejected. ADR-0022 keeps that flag false so the loop ending is not Verified complete.
- Treat a T038 pass as Markdown and DOCX verification success. Rejected. That would claim T039 and T040.
- Refuse every clean completion until T039 and T040 exist. Rejected. Those tasks are not stable requirements of REQ-COMP. This evaluator records that their success is not claimed instead of redefining clean completion.
- Store the report only in the SQLite `runs` row. Rejected. T011 schema is unchanged. The forensic log directory is already the durable run-evidence location.

## Consequences

- Pending, retry, partial, missing-asset, and logger-failed runs cannot be labeled clean complete.
- Persistent HTTP 500 problems stay visible and force an error-bearing partial headline.
- A content-complete conversation with a missing asset stays content-complete on that axis and missing on the asset axis.
- Clean completion does not mean T039 or T040 passed.
- Rollback is reverting this change. No archive migration is required. Existing runs simply have no execution report.

## Validation

Unit tests cover a clean multi-axis report, the never-clean-complete cases, HTTP 500 visibility, ignored producer verification status, rejection of a workflow completion claim, durable readback, and a source scan that forbids renderer and T039/T040 parser imports.

## Supersedes / superseded by

Does not supersede T006, T011, T020, T021, T028, or T038. Does not start T037, T039, or T040.


## Amendment — T039 evidence

T039 now exists. T030 still does not parse Markdown and is still the only completion authority. A caller may supply a T039 result. A clean pass is recorded as Markdown evidence. A failure or warning blocks clean completion. T040 stays not implemented. If no T039 result is supplied, the report still says Markdown fidelity is not implemented and does not claim success. This does not rewrite the completion decision above.

## Amendment — T040 evidence

T040 now exists. T030 still does not inspect DOCX packages and is still the only completion authority. A caller may supply a T040 result. A clean pass is recorded as DOCX package evidence. A failure or warning blocks clean completion. If no T040 result is supplied, the report still says DOCX package verification is not implemented and does not claim success. This does not rewrite the completion decision above.
