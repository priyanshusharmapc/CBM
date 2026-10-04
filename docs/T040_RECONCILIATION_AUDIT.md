# T040 Reconciliation and Code Integrity Audit

Date: 2026-10-04

## Scope

This audit reconciles the live GitHub implementation checkpoint after T040 against the frozen 197-requirement Google Drive specification set and reviews the Grok-authored T031-T040 implementation for correctness, integration, verifier independence, and regression risk.

Starting implementation checkpoint: `d900fe5d615d3fd346761ebe9489a14a24a240c5`.

All ten cited Grok implementation CI runs for T031, T032, T033, T034, T035, T036, T038, T030, T039, and T040 were independently re-read from GitHub Actions and were completed successfully on their recorded PR heads.

Green CI is valid evidence, but it does not close defects that the existing fixtures did not exercise.

## Reconciled task state

- Accepted-complete after audit: 37 of 57 tasks.
- Merged but reopened for correctness repair: T033, T038, T040, T030.
- Not yet implemented: T037 and T041 through T055.
- Stable requirements changed: 0.
- Live automated/programmatic ChatGPT acquisition remains disabled.

Previously merged implementation commits remain in history. Reopening means the task no longer satisfies its Done condition until the listed defects are repaired and revalidated.

## Confirmed findings

### A-001 T033 corrupts valid supplementary Unicode

Severity: high.

`src/render/structural-docx.ts` uses `xmlSafe()` to replace every code point above U+FFFD with U+FFFD. Valid XML 1.0 characters extend into supplementary Unicode planes, so emoji and other valid non-BMP text are silently changed in canonical DOCX output.

This violates full-text and fidelity requirements. Existing T033/T038/T040 tests contain no adversarial emoji/non-BMP fixture.

Required repair:
- preserve valid XML scalar values through U+10FFFF;
- reject/replace only characters forbidden by XML 1.0;
- add user and assistant fixtures containing supplementary Unicode;
- verify exact semantic readback through an independent DOCX path.

### A-002 T038 can agree with the same Unicode corruption

Severity: high.

`src/verify/core-source-output-verifier.ts` contains an independent-looking `xmlSafeText()`, but it repeats the same U+FFFD upper bound as T033. Therefore the verifier can transform the expected source string in the same incorrect way as the producer and accept corrupted DOCX text.

Required repair:
- remove the shared faulty assumption;
- compare source evidence using valid XML scalar semantics;
- add a mutation fixture proving T038 fails when a supplementary Unicode character is replaced.

### A-003 T040 does not comprehensively compare ordinary assistant prose

Severity: high.

T040 independently validates package structure, relationships, message IDs, user Prompt Index text, tables, code, links, assets, and auxiliary structures. It does not systematically require every ordinary assistant `text` block to survive semantic readback.

In combination with A-001 and A-002, an assistant message can lose or corrupt ordinary prose while message IDs remain intact and still evade the intended source-to-DOCX fidelity chain.

Required repair:
- independently compare every required human-readable text block for every selected message, not only user prompts;
- include adversarial mutations of assistant prose, including non-BMP text;
- preserve the producer/verifier implementation boundary.

### A-004 T033 patches global Date and Math.random across an await

Severity: high for concurrency/integration.

`withDeterministicDocumentClock()` replaces `globalThis.Date` and `Math.random`, then awaits `Packer.toBuffer()` before restoring them. Concurrent work in the same realm can observe the synthetic clock/random source. Concurrent DOCX renders can also interfere with each other's patch/restore ordering.

Existing deterministic-output tests do not exercise concurrent rendering or global leakage.

Required repair:
- achieve deterministic DOCX metadata/IDs without process-global mutation across an async boundary, or isolate the packing operation in a dedicated worker/realm;
- add concurrent render tests and a test proving unrelated Date/Math.random observations are unchanged.

### A-005 T030 permits clean-complete without mandatory T039/T040 verification

Severity: high.

`projectMarkdownFidelity()` and `projectDocxPackage()` treat absent evidence as `not-implemented` with `blocks: false`, and incomplete evidence also does not block. Unit tests explicitly expect `cleanComplete === true` while T039/T040 verification is absent.

That behavior conflicts with the canonical output/runtime contract, which requires independent conversion verification before an object is output-qualified or clean verified-complete.

Required repair:
- once T039/T040 are implemented mandatory gates, missing or incomplete T039/T040 evidence must block clean-complete for conversations requiring Markdown/DOCX;
- preserve distinct axes and do not convert absence into a false success claim;
- update completion-evaluator tests accordingly.

## Non-findings and strengths

- T031 branch/tree preservation has explicit missing-parent and cycle rejection tests and matches the canonical branch policy.
- T032 uses deterministic project-owned Markdown serialization and maintains the no-HTML boundary.
- T034 centralizes active-path/message/exchange/Prompt Index projection instead of letting Markdown and DOCX invent separate path logic.
- T035 keeps Standard versus Full Fidelity separation explicit and avoids private chain-of-thought targeting.
- T036 keeps reader/share outputs derived and non-canonical; its reader uses a restrictive CSP plus DOMPurify and local assets.
- T039 uses a genuinely separate remark parser path rather than calling the Markdown serializer.
- T040 uses separate package/semantic/reader libraries and does not import the DOCX producer.
- The T026 live-acquisition compliance boundary remains intact throughout the Grok changes.

## Next dependency state

Because T033, T038, T040, and T030 are reopened:
- T037 is blocked until repaired T038/T040 and the DOCX chain pass.
- T041 is blocked on repaired T038.
- T042 is blocked on repaired T030.
- T047 is blocked on repaired T038.
- T052 and T053 remain dependency-ready independent work.

The preferred correctness path is T033 repair -> T038 repair -> T040 repair -> T030 repair -> full regression/CI -> restore those tasks to accepted-complete -> resume the dependency graph.

## Completion rule

Do not restore T033, T038, T040, or T030 to accepted-complete merely because the original PR CI was green. Each repair must add regression fixtures for the demonstrated failure mode and pass the full existing baseline.

## Repair closure - 2026-10-04

All five confirmed audit findings are repaired and regression-covered.

- **A-001 / A-004, T033:** PR #80. Valid XML 1.0 supplementary Unicode is preserved through U+10FFFF, surrogate code points remain excluded, and deterministic Date/Math.random shims are restored before asynchronous ZIP settlement. Initial CI run `37204774859` failed because an audit-added test fixture accidentally changed display-math source; that failed run remains preserved. Corrected CI `37204847039` passed. Merge: `ee4353c339093a8cb20361e3888ee5d3a6c4dab8`.
- **A-002, T038:** PR #81. Independent DOCX expected-text handling now uses XML 1.0-valid scalar ranges. A mutation test corrupts supplementary Unicode while refreshing producer hashes and T038 rejects it. CI `37204943159` passed. Merge: `045dc4c3566953ddf50181ff292d9e2ca409176d`.
- **A-003, T040:** PR #82. Independent Mammoth and docx-preview paths now verify ordinary message prose, including assistant text and supplementary Unicode. The new corruption fixture fails both semantic and reader-content checks. CI `37205056543` passed. Merge: `709b9f2234d9272026be5fa7938de38c92724520`.
- **A-005, T030:** PR #83. Missing or partial T039/T040 evidence is now an explicit incomplete verification state that blocks clean-complete without being mislabeled as a missing output. Initial CI `37205187414` exposed two stale test expectations and remains preserved. Corrected CI `37205309726` passed 56 test files and 353 tests plus typecheck/build/scaffold verification. Merge: `120aa2c47f360f24cb9af273f08de893888d21bf`.

Accepted-complete state is restored to **41/57**. Stable requirements changed: **0**. T037 and T041-T055 remain unimplemented. Immediate dependency-ready work is T037, T041, T042, T047, T052, and T053. LibreOffice and Google Docs DOCX import/view qualification remain unexecuted and must not be claimed.
