# ADR-0036: Optional redacted share copy and offline reader

Status: Accepted

## Context

T036 implements REQ-OUT-016 and REQ-OUT-017 after T029, T034, and T011 are on main. T029 already defines share-copy redaction as derived, review-required, and unable to mutate canonical artifacts. T032 and T034 already produce the accepted Markdown transcripts. T011 already assigns canonical conversation and project identities.

The Plan already selected DOMPurify and KaTeX. No new dependency is added. T037 regeneration, T038 verification, T041 optional-output verification, T045 reader UI, and T030 are out of scope.

## Stable requirements

- REQ-OUT-016
- REQ-OUT-017

## Decision

`src/render/redacted-share-copy.ts` builds the optional share copy only from the accepted standard and full-fidelity Markdown strings. It calls T029 `createDerivedShareCopy` and does not implement a second redactor. Each derived file starts with a warning that redaction is heuristic and incomplete and may miss private information. The manifest records source and derived SHA-256 values, finding counts, `reviewRequired`, and explicit false values for automatic sharing, canonical mutation, replacement of canonical artifacts, completeness upgrade, and archive authority. Output paths stay under `Derived/Redacted Share Copy/` and are not current conversation filenames. DOCX bytes are not rewritten. Raw and Normalized JSON are not inputs to this generator.

`src/render/offline-reader.ts` builds one optional archive-level static reader under `Derived/Offline Reader`. The caller supplies accepted Markdown and the normalized conversation. Navigation uses `projectHumanReadablePath`. Grouping uses the canonical conversation id and, when present, the canonical project id from the same identity rules as the Archive Index. A null project id is General. Display HTML is a disposable view. The page runs bundled DOMPurify before every `innerHTML` assignment and bundled KaTeX for math. Stylesheet font URLs are rewritten to bundled woff2 files. The content security policy sets `connect-src 'none'`. The reader script has no fetch, XMLHttpRequest, or WebSocket call and exposes no backup, cloud sync, collision resolution, or SQLite edit control.

The search cache is `Derived/Offline Reader/reader-cache/search-index.json`. Deleting that path leaves reader data and every non-cache path in place. Rebuilding the cache reads reader data and writes the same bytes. The cache is marked not evidence. The reader manifest sets archive authority, canonical mutation, completeness upgrade, and live acquisition to false, and verification status to not independently verified.

No PDF file is emitted. Print is a local stylesheet and `window.print()`. The Plan did not select a PDF generator. Branch view highlights the provider active path and shows off-path normalized text as inspection, not as a replacement transcript. Richer timelines stay deferred.

These generators do not write the Archive Index and are not T006 current-file roles.

## Alternatives

- Re-render the share copy from Raw JSON. Rejected because that would be a second archive path instead of a derivation from accepted Markdown.
- Redact DOCX bytes. Rejected because T029 redaction is a text policy and the requirements do not define a redacted DOCX package.
- Add a PDF dependency. Rejected because the Plan did not select one. REQ-OUT-017 requires print, which the local stylesheet covers.
- Store the reader cache in SQLite. Rejected because that would risk a second authority beside the T011 index.
- Treat reader HTML as the canonical transcript. Rejected. `htmlArtifactEmitted` stays false for canonical transcripts.

## Consequences

- Optional outputs can be generated and deleted without changing accepted Raw, Normalized, Markdown, DOCX, or index completeness.
- Redaction remains an aid to review. A clean finding count does not mean the copy is safe to share.
- The reader can search, group, jump, show attachment types, and inspect the branch tree while staying read-only.
- T041 still has to verify optional-output identity. T045 still owns the product UI. T038 still owns independent verification.
- Live automated/programmatic ChatGPT acquisition remains disabled.

## Validation

Unit tests cover heuristic redaction of accepted Markdown, unchanged source text, non-canonical paths, local DOMPurify and KaTeX references, cache deletion and rebuild, identity mismatch, path traversal rejection, and a read-only reader script with no network call.

## Supersedes / superseded by

Does not supersede T029 redaction policy, T034 path selection, or T011 identity. Does not supersede T038 or T041.
