# ADR-0032: Canonical Markdown serializer

Status: Accepted

## Context

T032 implements REQ-OUT-003, REQ-OUT-010, REQ-OUT-011, and REQ-OUT-013 on top of the T015 normalized model and the T031 raw/normalized baseline.

The Plan selects a project-owned deterministic Markdown serializer. `unified`, `remark-parse`, and `remark-gfm` are already pinned for the later independent verifier (T039). They are not used to generate Markdown. No new dependency is added. DOCX remains T033. Independent verification remains T038/T039.

T034 owns active-path selection, Exchange/Message numbering, the Prompt Index, timestamp presentation, and the shared non-truncation policy. T035 owns the Deep Research activity/event policy. This task does not claim those requirements complete.

## Stable requirements

- REQ-OUT-003
- REQ-OUT-010
- REQ-OUT-011
- REQ-OUT-013

## Decision

The serializer reads the caller-supplied normalized message array. It does not walk the branch tree, invent an active path, assign message or exchange numbers, build a Prompt Index, or fabricate timestamps. Normalized messages have no timestamp field. Absent titles are labeled unavailable. Text is not truncated.

`Conversation.md` is the standard profile. It renders text, code, attachments, images, audio, video/realtime references, citations, search/source groups, artifacts, and Deep Research title/content/sources. Tool calls, tool results, execution output, provider-exposed reasoning summaries, and unknown blocks are omitted there with an explicit preservation note. If Deep Research has no content string, its raw payload is included so the only body is not dropped. Otherwise that raw payload is full-fidelity only.

`Conversation - Full Fidelity.md` renders every normalized message block in source order, plus conversation-level non-message objects. It does not add HTML.

Archive files use the canonical presentation: no YAML frontmatter and no table of contents. Optional additions may prepend YAML frontmatter or insert a table of contents, and citations may use deterministic reference definitions. Those additions do not replace or rewrite the canonical source strings. They are not separate archive artifacts.

Code fences grow until they are longer than every backtick run in the code. The code bytes inside the fence are not rewritten. Language info strings are preserved only when they are a safe token; otherwise the exact language is kept in a code span beside an unlabelled fence.

Text is escaped as CommonMark/GFM plain text. GFM tables already present as pipe tables are re-emitted with stable alignment markers and escaped cells. Math spans (`$...$`, `$$...$$`, `\(...\)`, `\[...\]`) are copied unchanged. Citations never receive a fabricated URL. Unsafe URLs are shown in code spans.

DOCX roles stay `Deferred Outputs/*.json` placeholders owned by T033, with `transcriptEmitted` and `htmlEmitted` false. No `.html` or `.docx` file is emitted. The aggregate `canonicalTranscriptFilenamesEmitted` flag stays false until DOCX filenames exist. SHA-256 metadata records the markdown bytes. The transaction is still not marked independently verified.

T004 path budgets still reserve the old markdown placeholder names. Those files are not emitted.

## Alternatives

- Generate Markdown with remark/unified. Rejected because the Plan assigns those packages to independent verification, not to the project-owned serializer.
- Leave both markdown roles deferred. Rejected because T032 owns those slots.
- Occupy the DOCX filenames. Rejected because T033 owns DOCX.
- Add Prompt Index, numbering, and active-path filtering now. Rejected because those are T034 and the normalized message array is the caller projection.

## Consequences

- Staged T032 transactions contain real Markdown transcripts and deferred DOCX JSON.
- Output qualification still requires T033 and T038.
- Standard versus full-fidelity coverage of tools, execution, reasoning, unknown blocks, and non-message objects is explicit, but T034/T035 are not complete.
- Live automated/programmatic ChatGPT acquisition remains disabled.

## Validation

Unit tests prove byte-stable output, dynamic fences, table/math/link preservation, unresolved citations without invented URLs, optional frontmatter/TOC/reference citations that keep source content, full-fidelity auxiliary coverage, no HTML or DOCX bytes, and T006 prepare/stage integration.

## Supersedes / superseded by

Supersedes the Markdown placeholder decision in ADR-0031. The DOCX placeholder sentence in this ADR is superseded by ADR-0033. The decision to defer active-path selection, numbering, the Prompt Index, and timestamp presentation is superseded by ADR-0034.
The decision to defer Deep Research activity and full-fidelity event serialization is superseded by ADR-0035.

## Round 9 amendment (2026-10-17)

- Assistant message text is provider-authored Markdown and is passed through (`src/render/provider-markdown.ts`): headings are demoted under the message heading, raw HTML is escaped, lone `$` is escaped, and LaTeX `\(..\)` / `\[..\]` delimiters are rewritten to `$..$` / `$$..$$` so CommonMark does not eat the backslashes (BUG-R9-02). User-typed text is still literal and escaped by `escapePlainText`, with hard line breaks.
- GFM footnote labels are scoped per message (`[^m3-1]`) so labels cannot collide across messages (BUG-R9-19).
- Attachments and images show the stored file path, size and SHA-256 when the engine has stored the bytes, and a relative link (BUG-R9-07/08). The document header shows local time, archived/starred/pinned status and the product build id (BUG-R9-11/13/14).
- Standard vs Full Fidelity remains as specified above; the corpus goldens in `tests/fixtures/round9/golden/` show the exact difference (tool results, reasoning summaries, execution output appear only in Full Fidelity). BUG-R9-17 was closed as conforming.
