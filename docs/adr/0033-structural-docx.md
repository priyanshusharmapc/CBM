# ADR-0033: Direct structural DOCX renderer

Status: Accepted. [ADR-0044](0044-output-set-v2.md) supersedes the output set
and presentation described here. Direct structural OOXML remains the renderer
approach for the single Standard DOCX.

## Context

T033 implements REQ-OUT-004, REQ-OUT-014, and REQ-OUT-015 on top of the T015 normalized model and the T031 raw/normalized baseline. T032 is already on main. DOCX bytes must not be produced by converting Markdown or HTML.

The Plan selects dolanmiu/docx for direct OOXML/WordprocessingML. `package.json` and the source register already pin `docx@9.8.1`. The installed package license is MIT. No new package is added. Mammoth and docx-preview stay unused because T040 owns independent DOCX verification.

T034 owns active-path selection, Exchange/Message numbering, the Prompt Index, timestamp presentation, and the shared non-truncation policy. T035 owns the Deep Research activity/event policy. This task does not claim those requirements complete.

## Stable requirements

- REQ-OUT-004
- REQ-OUT-014
- REQ-OUT-015

## Decision

The renderer reads the caller-supplied normalized message array. It does not import the Markdown serializer, walk the branch tree, invent an active path, assign message or exchange numbers, build a Prompt Index, or fabricate timestamps. Normalized messages have no timestamp field. Absent titles are labeled unavailable. Accepted text is not truncated. OOXML-illegal characters are replaced with U+FFFD so the rest of the text remains visible.

`Conversation.docx` is the standard profile. It renders text, code, attachments, images, audio, video/realtime references, citations, search/source groups, artifacts, and Deep Research title/content/sources. Tool calls, tool results, execution output, provider-exposed reasoning summaries, and unknown blocks are omitted there with an explicit preservation note. If Deep Research has no content string, its raw payload is included so the only body is not dropped. Otherwise that raw payload is full-fidelity only.

`Conversation - Full Fidelity.docx` renders every normalized message block in source order, plus conversation-level non-message objects.

Document title, metadata, transcript, and role labels are Word headings. ATX-style lines and list-marked lines in text become heading styles and numbering while the original line text, including the marker, is kept. Pipe tables already present in text become Word tables; cell text is kept. Code uses a monospace shaded paragraph and is not rewritten. Math spans stay as source text. Citations with a safe http, https, or mailto URL become external hyperlinks. Missing or unsafe URLs stay visible text and are not given an invented destination. Images and other attachments are visible references. Image bytes are not embedded because the normalized model does not carry those bytes.

Page size, margins, a header, a footer page number, a page break before the transcript, and keep-next role headings provide the pagination structure. Package timestamps and dolanmiu/docx relationship identifiers are generated under a fixed clock and seeded random source so the same normalized input yields the same bytes. That stability is for archive hashing. It is not a claim that independent verification compares raw ZIP equality.

No HTML file is emitted. The package is not an HTML embedding.

The baseline records both Markdown and DOCX artifacts, leaves `deferredRoles` empty, and still reports `not-independently-verified` with owner T038. `canonicalTranscriptFilenamesEmitted` becomes true because the four canonical filenames exist. That flag is not a verification result.

T004 path budgets still reserve the old deferred placeholder names. Those files are not emitted.

## Alternatives

- Convert HTML or Markdown into DOCX. Rejected by REQ-OUT-014 and by this task.
- Leave the DOCX roles as JSON placeholders. Rejected because T033 owns those slots.
- Add Prompt Index, numbering, and active-path filtering now. Rejected because those are T034 and the normalized message array is the caller projection.
- Verify with Mammoth or docx-preview in this task. Rejected because that is T040.
- Embed image bytes that the normalized model does not contain. Rejected because it would invent content.

## Consequences

- Staged T033 transactions contain real Markdown and DOCX transcripts and no deferred renderer JSON.
- Output qualification still requires T038. T040 is not done.
- Standard versus full-fidelity coverage of tools, execution, reasoning, unknown blocks, and non-message objects is explicit, but T034 and T035 are not complete.
- Live automated/programmatic ChatGPT acquisition remains disabled.

## Validation

Unit tests prove byte-stable OOXML, headings, lists, tables, code, citations, metadata, attachment references, page setup, visible fallbacks, no HTML embedding, full-fidelity auxiliary coverage, and T006 prepare/stage integration. Tests reopen the ZIP package directly. They do not call Mammoth or docx-preview.

## Supersedes / superseded by

Supersedes the DOCX placeholder decision in ADR-0031 and the DOCX placeholder sentence in ADR-0032. Does not supersede Markdown generation or independent verification. The decision to defer active-path selection, numbering, the Prompt Index, and timestamp presentation is superseded by ADR-0034.
The decision to defer Deep Research activity and full-fidelity event serialization is superseded by ADR-0035.

## Round 9 amendment (2026-10-17)

The DOCX body is built from the same Markdown the `.md` transcript contains, parsed with micromark/mdast (GFM) in `src/render/docx-markdown.ts` (BUG-R9-03). Headings, bold/italic/strike, inline code, links, lists (nested, ordered, task), block quotes, tables (cell count limited to the header width as GFM does, BUG-R9-20), code blocks, math and footnotes become real Word structures. Stored images are embedded as `<w:drawing>`. The package verifier compares visible text derived from the same parse. Known cosmetic gap: a list inside a block quote has no left border (BUG-R9-23).
