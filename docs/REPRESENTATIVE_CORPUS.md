# Representative corpus fixtures (T051)

The T051 fixture set is an isolated, sanitized test-only copy of selected representative conversation material from the read-only Google Drive `LLM Conversations` corpus.

## Source authority

Corpus root Drive ID:

`1KXuaYG3pJsRPPPuePW5b7xWdNzARMOJ8`

The source corpus was inspected read-only. T051 does not rename, move, edit, delete, or otherwise mutate any Drive source object.

## Included fixtures

### chatgpt-mantis-short

Source file ID:

`1jIH1TeFY4umih22gBdiXQZ-bqj0pu0-y`

A benign short ChatGPT conversation was selected because it includes a multi-turn exchange, a consecutive assistant continuation, table-like explanatory prose, and ordinary Unicode-safe text.

Presentation-only HTML/CSS and an image placeholder token were removed. Only conversational text was copied.

### third-party-iit-structured

Source file ID:

`1gXbVCZHlLZcogMXj2qbin8oz8O0rDKpw`

A bounded topic-safe turn pair was copied from a much larger third-party forensic conversation. The original file contains forensic metadata that is not appropriate test data. T051 excludes that metadata, local paths, session/thread identifiers, and unrelated conversation turns. The fixture preserves long-form headings, ordered explanation, table-like concepts, and the Phi (Φ) symbol for renderer qualification.

## Isolation and sanitization

Repository fixture files are not archive authority and are never written back to Drive.

The validator rejects:

- Windows/private home paths;
- email addresses;
- bearer/API/JWT-style secrets;
- credential-bearing URLs;
- opaque session/thread identifiers;
- network URLs in conversation text;
- script/fetch/XMLHttpRequest executable/network material;
- undeclared fixture files.

Every fixture has one immutable manifest entry containing its Drive file ID, title, MIME type, source modification time, selection rationale, expected role sequence/features, and sanitization actions.

## Downstream use

T050 may render these fixtures alongside synthetic adversarial fixtures. T051 itself makes no content-correctness claim about the conversational subject matter; these records are structural conversion/visual test material only.
