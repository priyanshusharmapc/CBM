# Recursive visual output QA (T050)

T050 qualifies human-readable Markdown and DOCX on two independent axes:

1. **semantic completeness/fidelity** — T039 and T040 must pass against the exact normalized source;
2. **rendered readability** — local rendered output must remain readable and unclipped and must visibly contain required source markers.

A visually attractive document that drops source content fails T039/T040. A semantically complete document with horizontal clipping, tiny text, missing visible pages, or absent key markers fails the readability gate.

## Adversarial fixture

The generated T050 fixture contains:

- 25 user prompts and a large Prompt Index;
- long prompts and response paragraphs;
- same-role assistant continuations;
- ISO timestamp evidence in source extras/text;
- long unbroken tokens;
- fenced code with fence-like content;
- execution output;
- Markdown tables, ordered/unordered lists and math;
- resolved and unresolved citations;
- search-source groups;
- image, file and audio references;
- tool call/result;
- Deep Research content and source references;
- artifact content;
- provider-exposed reasoning summary;
- unknown future provider content;
- non-message canvas content;
- emoji and supplementary Unicode.

Both Standard and Full Fidelity profiles are generated.

## Semantic gate

`tests/visual/t050-semantic-visual.test.ts`:

- renders Standard/Full Fidelity Markdown through T032;
- renders Standard/Full Fidelity DOCX through T033;
- verifies Markdown independently through T039;
- verifies DOCX package/semantic/readback independently through T040;
- emits exact local Markdown/DOCX evidence under `test-results/visual/t050/`;
- proves an otherwise well-formed truncated Markdown prefix fails;
- proves a complete-but-unreadable synthetic observation fails.

## Rendered gate

`tests/browser/t050-visual-output.spec.ts` uses Chromium only on local synthetic content.

Markdown is rendered through the product's derived-reader Markdown display transformation. DOCX bytes are rendered through a browser-bundled `docx-preview` reader. The browser gate measures:

- document horizontal overflow;
- minimum rendered text size;
- rendered text length;
- DOCX visible page count;
- presence of required beginning/middle/end semantic markers.

Top and bottom screenshots are attached for every adversarial profile/surface and representative fixture. Observation JSON files are retained in `test-results/visual/t050/`.

## Representative corpus

T050 additionally runs both T051 sanitized representative fixtures through T032/T033/T039/T040 and local browser rendering.

## Evidence policy

CI uploads `test-results/` and `playwright-report/` even on failure. Failed qualification evidence is not deleted. T050 cannot be accepted unless semantic fidelity and rendered readability both pass.

No live ChatGPT acquisition or personal account is used.
