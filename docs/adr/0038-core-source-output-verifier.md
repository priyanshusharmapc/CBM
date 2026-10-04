# ADR-0038: Independent core source/output verifier

Status: Accepted

## Context

T038 implements REQ-ARCH-010 and REQ-VERIFY-001 through REQ-VERIFY-009 after T031, T034, and T019 are on main. T036 is also on main and is not a dependency of this verifier.

The Plan puts verification in `verify/`, separate from `render/`. Renderer success is not verified completion. Markdown parser verification is T039. DOCX package, Mammoth-class, and docx-preview verification is T040. The multi-axis completion evaluator is T030. Optional derived-output identity is T041.

## Stable requirements

- REQ-ARCH-010
- REQ-VERIFY-001
- REQ-VERIFY-002
- REQ-VERIFY-003
- REQ-VERIFY-004
- REQ-VERIFY-005
- REQ-VERIFY-006
- REQ-VERIFY-007
- REQ-VERIFY-008
- REQ-VERIFY-009

## Decision

`src/verify/core-source-output-verifier.ts` reopens caller-supplied bytes. It does not import `src/render`, remark, unified, mammoth, docx, docx-preview, or zip.js. It may use the public normalized parser, pagination-proof type, source-trust classification types, and the shared SHA-256 function.

It recomputes SHA-256 and byte length for Raw JSON, Normalized JSON, both Markdown transcripts, and both DOCX transcripts, and compares them to `_record.json`. A hash mismatch is a failure even when the file still exists.

It reopens Raw JSON and Normalized JSON directly. Human-readable coverage uses the reopened normalized messages. The active path is reimplemented from `sourceExtras.branchTree` and message `sourceNodeId`. It does not call `projectHumanReadablePath`, `renderCanonicalMarkdown`, or `renderStructuralDocx`.

Markdown coverage searches reopened text. It does not build a Markdown AST. DOCX coverage inflates `word/document.xml` and reads visible paragraph text. It does not check package relationships, content types, or well-formedness of the rest of the package. Those remain T040. Hyperlink targets that live only in OOXML relationships are not required as visible document text; visible citation titles and source ids are. That split keeps T038 from becoming the T040 package verifier.

Selected message ids, user prompt text, representative opening, middle, and trailing messages, and profile evidence strings must be present. Material absence is a failure. A long conversation that contains only a recent-turn excerpt fails. Off-path normalized messages are not required in the human-readable outputs.

Full-fidelity-only evidence must appear in full-fidelity outputs. If that evidence also appears in standard output, the result is a warning. A warning is not coverage loss, and it still blocks clean verified-complete.

Source completeness is independent of renderer success. Clean verified-complete requires `structured-complete` plus `COMPLETE`. `PARTIAL`, `UNKNOWN`, any other trust class, or a supplied pagination proof that is not explicit `SOURCE_EXHAUSTED` termination blocks that claim. A null pagination proof does not, because official export and other non-paginated producers have no cursor chain. Omitted source-completeness evidence also blocks the claim.

The record's `verificationStatus` is ignored. Optional derived paths are ignored and cannot upgrade completeness. The verifier does not mark a T006 transaction verified and does not evaluate the T030 completion axes. It reports `independentVerificationPassed` and `completenessPassed` for a later caller.

No dependency was added.

## Alternatives

- Call the Markdown and DOCX renderers and compare their output to the files. Rejected. That would make producer success the verifier.
- Parse Markdown with remark and DOCX with Mammoth. Rejected. The Plan assigns those paths to T039 and T040.
- Treat a missing pagination proof as incomplete for every source. Rejected. T019 proofs belong to paginated acquisition. Non-paginated structured-complete input would become unverifiable.
- Require every citation URL in `word/document.xml`. Rejected. The generator stores many URLs as relationships. Requiring them here would implement part of T040.

## Consequences

- Producer baseline status stays `not-independently-verified` until a caller runs this verifier.
- Beautiful truncation and same-size hash drift fail even when files are syntactically plausible.
- Partial, unknown, DOM, and incomplete-pagination sources cannot become clean verified-complete because the outputs look finished.
- T039, T040, T041, T037, and T030 remain unstarted by this change.

## Validation

Unit tests cover a complete reopen, partial and pagination-incomplete blocking, rewritten-hash truncation, same-size hash drift, a nine-message virtualized conversation, recent-turn truncation, ignored optional output, and a source scan that forbids producer and T039/T040 imports.

## Supersedes / superseded by

Does not supersede T031 through T036. Does not supersede T039, T040, or T030.
