# ADR-0041: Independent DOCX package verifier

Status: Accepted

## Context

T040 implements REQ-VERIFY-011 and REQ-VERIFY-014 after T033 and T038. The Plan selects independent ZIP/OOXML package and relationship inspection, a Mammoth-class semantic parser, and a docx-preview-class rendered readback. Those libraries were already pinned. T038 reopens bytes and scans visible document.xml text, but that scan is not this verifier. T030 is the completion authority and previously hard-coded T040 as not implemented.

## Stable requirements

- REQ-VERIFY-011
- REQ-VERIFY-014

No other stable requirement is claimed. REQ-OUT-026 and REQ-TEST-021 remain T037. REQ-VERIFY-012 and REQ-VERIFY-013 remain T041.

## Decision

`src/verify/docx-package-verifier.ts` checks each standard and full-fidelity document without importing `src/render/structural-docx.ts` or the `docx` producer.

Package inspection uses @zip.js/zip.js 2.23.0 (BSD-3-Clause), the packaging library already pinned by the Plan. jszip is not added. Required parts are `[Content_Types].xml`, `_rels/.rels`, `word/document.xml`, `word/_rels/document.xml.rels`, and `word/styles.xml`. The main content type must be the WordprocessingML document type. Exactly one officeDocument relationship must resolve to `word/document.xml`. Relationship targets that are missing fail. `altChunk` fails. This structural check is not the T038 visible-text scan.

Semantic text and tables use mammoth 1.13.0 (BSD-2-Clause) through `convertToHtml` and `extractRawText`. The Node build is given `{ buffer }` because its unzip option does not accept `arrayBuffer`.

Word-compatible readback uses docx-preview 0.4.1 (Apache-2.0) through `parseAsync` and `renderDocument`. Node has no DOM, so the host is @xmldom/xmldom 0.8.15 (MIT), already installed as mammoth's dependency. It is not added to package.json. The host `Node` stand-in recognizes xmldom nodes so docx-preview does not rebuild the wrapper without document text.

LibreOffice is not shelled out to, and Google Docs is not uploaded to. Both are recorded as `not-executed`. REQ-VERIFY-011 says those paths apply where feasible. This local and CI verifier does not treat their absence as a failure and does not claim those host applications passed. The passing Word-compatible path is docx-preview.

Expectations come from the normalized conversation inside this module. They cover the title, conversation id, profile marker, message headings, roles, ids, prompt text, tables, code, citation hrefs, the unresolved-citation sentence, image fallback text, attachment name and sha256, the standard versus full-fidelity auxiliary split, and opening, middle, and trailing ids. Omitted ids may appear only inside the producer's omission sentence.

T038 still reports `docxPackageVerifierImplemented: false`. T039 still does too. T040 is a separate verifier. T030 accepts an optional T040 evidence object and records it. T030 does not inspect DOCX packages, does not import mammoth or docx-preview, and does not claim success from the producer. If evidence is absent, T030 still does not claim DOCX package verification and does not newly block clean completion. A supplied failure or warning blocks clean completion.

No dependency was added. No lockfile change.

## Alternatives

- Import the DOCX producer and treat a successful render as verification. Rejected. REQ-VERIFY-014 forbids the generator from being the sole parser of its own output.
- Treat the T038 visible document.xml text scan as this verifier. Rejected. That scan is not package, relationship, semantic, or reader verification.
- Add jszip. Rejected. The Plan's packaging library already pinned here is zip.js.
- Shell out to LibreOffice or upload to Google Docs. Rejected. CI does not install LibreOffice, and a Drive upload is outside this task. The requirement says those paths apply where feasible.
- Fail every document because those host apps were not executed. Rejected. That would make a clean independent pass impossible in this environment and would claim a host-app failure that was not observed.
- Make T030 parse DOCX. Rejected. That would turn the completion authority into a second verifier.
- Block every clean completion until T040 evidence is present. Rejected. ADR-0039 already refused to redefine clean completion around a verifier that was not part of the REQ-COMP set. Evidence can now be supplied; absence still means "not claimed."

## Consequences

- A corrupt package, a broken relationship, altChunk, a dropped table cell, dropped code, a replaced citation, a removed image fallback, auxiliary leakage, and an inserted off-path id fail even when the producer originally succeeded.
- T037 and T041 are not started.
- Rollback is reverting this change. No archive migration is required.

## Validation

Unit tests cover a producer-generated fixture, a corrupt package, a missing part, a broken relationship, altChunk, a dropped table cell, dropped code, a replaced citation, a removed image fallback, auxiliary leakage, off-path insertion, and a source scan that forbids producer imports. T030 tests record a supplied pass, block on a supplied failure, and leave absence unclaimed.

## Supersedes / superseded by

Does not supersede T033, T038, T039, or T030. Does not start T037 or T041.
