# CBM Round 9 bug log (R9-xx)

Status key: FIXED = code change + falsifiable regression test with exact expected output, proven by mutation (reverting the fix makes the test fail). OPEN = not fixed, with reason.
Box commits: base ce49848 (Z: dirty tree as synced) .. round 9 head (see patch/). Tests live in `tests/unit/round9/` unless named.

| ID | Sev | Bug | Root cause | Fix | Test | Status |
|---|---|---|---|---|---|---|
| R9-01 | HIGH (P3 #1) | Project folder named by its id; no project instructions; no Project Sources in a whole-account Full Export | live client never kept the project name on the conversation; nothing persisted instructions; selection only pulled Sources for explicitly selected projects | `chatgpt-live-client.ts` caches project names from `listProjects` and sets `project_name`; new `persistProductionProjectInstructions` writes `Project Instructions.md` (previous copy kept as `... - previous-<sha12>.md`); `fullAccountExport` selects all Project Sources | projects.r9 (6) | FIXED (existing id-named folders are not moved; current-thread runs that never listed projects can still fall back to the id) |
| R9-02 | HIGH (P3 #2) | Markdown double-escaped (`\*\*`), LaTeX backslashes lost | assistant text (already Markdown) went through the plain-text escaper; `\(`/`\[` are CommonMark escapes | `provider-markdown.ts`: assistant Markdown passthrough with containment (heading demotion, HTML escaping, lone `$` escaped, `\(..\)`/`\[..\]` -> `$..$`/`$$..$$`); user text stays literal | corpus-golden, canonical-markdown, markdown-fidelity-verifier | FIXED |
| R9-03 | HIGH (P3 #3) | DOCX had no real formatting (raw Markdown in monospace) | DOCX builder wrote message text as plain runs | `docx-markdown.ts`: mdast/GFM -> real headings, bold/italic/strike, code, links, lists, quotes, tables, math, footnotes, embedded images | docx-inline-format.r9, corpus-golden (paragraph styles), structural-docx | FIXED |
| R9-04 | MED (P3 #4) | Uploaded image saved/shown under file id, not its real name | image parts ignored `metadata.attachments` | `official-export.ts` `attachmentForPointer` takes name+MIME from `metadata.attachments` | normalizer-names.r9 | FIXED |
| R9-05 | MED (P3 #5) | Account user-id (`user-...`) and email leaked outside raw JSON | upload paths and top-level extras copied verbatim into Normalized/sidecars | `providerFileName` (basename, id redacted) + `redactAccountIdentifiers`; Raw stays verbatim as evidence | normalizer-names.r9 | FIXED |
| R9-06 | MED (P3 #6) | Activity logs were 76% of archive | every debug fs op logged as two full JSON events | schema-2 compaction: `-started` folded into `-complete`, short-key lines; P3 sample 18.86 MB -> 7.37 MB (39.1%) | activity-compaction.r9 (exact NDJSON) | FIXED |
| R9-07 | LOW (P3 #7) | Attachment size/hash "unavailable" | engine never passed stored-file evidence to renderer | engine rebuilds baseline with asset evidence after attachments stored, re-verifies, keeps original on failure | engine-asset-evidence.r9 | FIXED |
| R9-08 | LOW | No attachment links; no images in DOCX | as R9-07 | relative links; `<w:drawing>` for stored images | engine-asset-evidence.r9 | FIXED |
| R9-09 | LOW | Code fence labelled `unknown` | provider placeholder language used verbatim | placeholder dropped | canonical-markdown | FIXED |
| R9-10 | LOW | Empty message headings with no body | no note for empty messages | `EMPTY_MESSAGE_NOTE` | canonical-markdown | FIXED |
| R9-11 | LOW | No readable local time | only epoch/UTC shown | `localTimeLabel` (Intl, per-instant DST) | corpus-golden, windows-names-dst.r9 | FIXED |
| R9-12 | LOW | `last_checked_at` = provider update time | wrong field mapped in revision ledger | uses run time | revision-ledger test | FIXED |
| R9-13 | LOW | Archived/starred status missing | header never showed it | transcript header shows Archived/Starred/Pinned; SQLite v1-to-v2 migration adds nullable starred/archived/pinned columns and live acceptance updates | archive-index-schema, revision-ledger, full chain | FIXED |
| R9-14 | LOW | No product build id anywhere | no build identity | esbuild `__CBM_BUILD_ID__` = `<version>+src.<12hex>`; shown in transcripts, `execution-report.json` (`productBuildId`), `BACKUP_COMPLETE.json` | build-id.r9, engine-asset-evidence.r9 | FIXED |
| R9-15 | LOW (found) | Offline reader showed backslash escapes literally | home-made Markdown reader | micromark+GFM in reader | redacted-share-reader | FIXED |
| R9-16 | LOW | Empty `_transactions/<id>/stage/` folders left behind | cleanup removed files only | `removeEmptyStageDirectories` (deepest first, non-recursive, best effort) | stage-cleanup.r9 (2) | FIXED |
| R9-17 | LOW | "Full Fidelity looks the same as Standard" | not a bug: ADR-0032 says they differ only for tool/reasoning/execution/unknown content; normal chats have none | none; goldens show the exact difference | corpus-golden | CLOSED (conforms) |
| R9-18 | MED (found) | Verifiers false-failed valid output (setext, entities, link titles, task boxes, footnote refs, inline HTML, citation markers) | line/regex token matching instead of parsed visible text | mdast-based `visibleMarkdownText`, entity decoding, letters-only assistant comparison | corpus-golden (verifiers all pass except declared source-completeness) | FIXED |
| R9-19 | MED (found) | Footnote labels collided across messages in one .md | GFM footnotes are document-global | labels scoped per message `[^m3-1]` | corpus-golden | FIXED |
| R9-20 | LOW (found) | DOCX tables kept cells beyond the header width (GFM drops them) | renderer used row length | header-width slicing in renderer+verifier | corpus-golden | FIXED |
| R9-21 | LOW (found) | Audio "transcription" and "asset" labels merged into one paragraph | missing blank line | separate paragraph | corpus-golden | FIXED |
| R9-22 | LOW (found) | Canvas (canmore create_textdoc) shown as JSON code block | no canvas renderer | Canvas objects render as titled Full Fidelity Markdown/DOCX document sections with authored body and retained technical structure; Raw is unchanged | canonical-markdown, structural-docx, T049, mutation proof | FIXED |
| R9-23 | LOW (found) | DOCX list inside a block quote has no left border | docx lib border is per paragraph; list paragraphs use numbering style | quote border is applied to every quoted paragraph including list items | structural-docx, mutation proof | FIXED |
| R9-24 | MED (found) | Project Sources path ignored the project's existing folder | Sources path planned from id, not the existing root | rebase onto `existingProjectRoots` | projects.r9 | FIXED |
| R9-25 | LOW (found) | Windows reserved names `COM¹`-`³`, `LPT¹`-`³`, `CONIN$`, `CONOUT$`, `CON .txt` not made safe | reserved-name regex incomplete | regex extended | windows-names-dst.r9 | FIXED |

Not a bug: the reasoning `thoughts` body is deliberately not rendered (REQ-INGEST-006).
Hunt also covered (no bug): DST transitions and half-hour/45-minute zones (guard test added); `.`/`..`/trailing-dot names; NUL characters.
Pre-1900 local-mean-time labels now use explicit `(LMT)` instead of a rounded
minute offset; the regression is covered by the Round 9 time test.

## Release-program hardening note

The additional release-program backlog and final-hash evidence are authoritative
in `RELEASE_PROGRAM\04_BACKLOG.csv`, `03_TRACEABILITY_MATRIX.csv`, and
`evidence\2026-10-18\final-455BE99A`. The final owner-deferred list is kept
separate from automated PASS evidence. Agent-owned release findings BL-008 and
BL-019 are closed in the final candidate evidence.

## Correction to the BUG-R8-14 record

Round 8 recorded BUG-R8-14 (uploaded attachment names) as fixed and verified. That was overstated: the R8 fix covered file attachments, but image parts still took their name from the file id (the P3 sample showed this). The remaining part is R9-04, fixed in Round 9. The old record is left unchanged on Z: (append-only); this note supersedes it.
