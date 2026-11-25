# ADR-0042: Standard output is a reading copy

Status: Accepted (owner decision, 2026-10-31)

## Context

The Standard Markdown/DOCX transcript was built as a lighter Full Fidelity
copy. It still carried the conversation id, a profile marker, message ids,
exchange numbers, long Created/Updated lines with the raw provider value,
"derived UTC" provenance, a Prompt Index, notices about omitted auxiliary
content, and attachment hashes and provider ids.

The owner reviewed rendered samples against the PDF exports from other
backup tools kept in the user's LLM Conversations / Navigator folders
(grey page, green prompt blocks, minimal metadata) and decided that the
beautified copy must be a pure reading copy: no provenance, no message ids
("the message number is doing that job already"), and time either excluded
or kept very short. Full Fidelity keeps everything.

Product-scope change: the owner accepted REQ-OUT-027 and scoped
clarifications of REQ-OUT-019, REQ-OUT-020 and REQ-OUT-022 (below). They
are mirrored in `CONTROL/REQUIREMENT_STATUS.csv`. The canonical Google Drive
registry includes the amendment. The task graph maps REQ-OUT-027 to T034,
and the T055 closure snapshot records the verified 198-requirement mapping.
Final-candidate convergence remains pending.

## Stable requirements

- REQ-OUT-019 (amended scope)
- REQ-OUT-020 (amended scope)
- REQ-OUT-021
- REQ-OUT-022 (amended scope)
- REQ-OUT-027 (new)
- REQ-OUT-012, REQ-VERIFY-014 (verifiers stay independent of the renderers)

## Requirement text

REQ-OUT-027 ACCEPTED (2026-10-31): The standard Markdown/DOCX transcript is a
reading copy. It shows the model name when the source exposes one, the title,
one short conversation date and the message count, then the conversation.
Each message carries a short speaker label and its Message Number
(for example "You · #3", "ChatGPT · #4"). User prompts are shown verbatim in
a tinted block. It does not show the conversation id, message ids, exchange
numbers, raw or derived timestamp provenance, a Prompt Index, profile
markers, omitted-content notices, attachment hashes, provider ids or source
categories. Attachments show name, type, readable size and a link to the
stored file. Code keeps its exact text with light syntax colour. Full
Fidelity keeps every identifier, timestamp, index and technical structure.

REQ-OUT-019 clarification: Message Numbers are unique and sequential in both
profiles and identical between them. Exchange Numbers are shown in Full
Fidelity; the Standard reading copy shows Message Numbers only.

REQ-OUT-020 clarification: the Prompt Index is generated for Full Fidelity.
Every generated Prompt Index still contains every canonical-path prompt
verbatim and in full. The Standard reading copy shows each prompt verbatim
in place instead of a separate index.

REQ-OUT-022 clarification: source timestamps are preserved in normalized data
and in Full Fidelity outputs when present and are never fabricated. The
Standard reading copy shows at most one short conversation date (for example
"21 Sep 2026") and omits it when the source has no usable timestamp.

## Decision

- `renderCanonicalMarkdown` and `renderStructuralDocx` branch on profile.
  Standard renders a reading header (`*ChatGPT · model*`, `# Title`,
  `date · N messages`) and a `## Conversation` section with
  `### <Speaker> · #<N>` labels. Full Fidelity is unchanged in content.
- DOCX reading copy: Calibri body, navy headings, green-tinted user prompt
  blocks with a left bar, grey speaker labels with a hairline rule above
  each prompt, page header with the title only, "Page N of M" footer.
- Attachments in Standard: one quiet line (name, type, readable size,
  "open file" link) plus alt text, caption or description when present.
- Citations in Standard: the link only, no source id or diagnostic.
- The offline reader keeps `#message-N` anchors for reading-copy labels.
- Verifiers check the reading copy independently: speaker labels and numbers
  against the normalized messages, representative coverage by label,
  text/code/table/math/link evidence as before, and absence of
  auxiliary-content notices. Message-id, timestamp, hash and provider-id
  evidence is required only in Full Fidelity.

## Alternatives

- Keep ids in small grey text. Rejected by the owner: ids are not reading
  content and the message number already identifies the message.
- Drop timestamps from both profiles. Rejected: REQ-OUT-022 provenance stays
  in normalized data and Full Fidelity.
- Remove the Canvas technical structure from Standard. Rejected for now:
  the independent verifiers need it and tool-call code stays in Standard by
  owner decision #7.

## Consequences

- Standard goldens and the visual baselines change; Full Fidelity goldens
  change only where shared helpers changed.
- Readers who need ids, exact times or the Prompt Index open the Full
  Fidelity file, which is always written next to the reading copy.

## Validation

- `tests/unit` (canonical-markdown, structural-docx, verifier suites,
  round 8/9/10 goldens), `tests/contract`, `tests/suite-a`, `tests/visual`.
- Rendered DOCX → PDF → PNG review of the sample corpus.

## Supersedes / superseded by

Narrows the Standard-profile parts of ADR-0034 (Prompt Index and timestamp
presentation). ADR-0034 continues to govern Full Fidelity.
