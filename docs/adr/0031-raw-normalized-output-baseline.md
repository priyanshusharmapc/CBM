# ADR-0031: Raw/normalized output baseline

Status: Accepted

## Context

T031 implements REQ-OUT-001, REQ-OUT-002, REQ-OUT-005, REQ-OUT-006, and REQ-OUT-008 on top of the T015 normalized model and the T006 conversation transaction.

The content-fidelity specification requires source-faithful Raw JSON, deterministic Normalized JSON, preservation of the branch/tree without a branch annex, SHA-256 for accepted archival artifacts, and no HTML artifact. Markdown and DOCX remain later tasks. The existing transaction contract still requires those renderer roles before a conversation transaction can be prepared, but it did not define a placeholder.

## Stable requirements

- REQ-OUT-001
- REQ-OUT-002
- REQ-OUT-005
- REQ-OUT-006
- REQ-OUT-008

## Decision

Raw Conversation.json is the highest stored conversation evidence.

If the producer supplies original UTF-8 JSON bytes, those bytes are stored and hashed unchanged. That digest is the original byte hash. A canonical object hash is also recorded and is never labeled as the original byte stream. If only a parsed object is available, the stored raw file is canonical JSON and the original byte hash stays unavailable.

Normalized Conversation.json is produced with the existing T015 serializer and must reopen through the T015 parser. The caller-supplied T015 message projection is not rewritten into synthetic messages. The complete mapping/tree, including off-path nodes and nodes without messages, is attached at `sourceExtras.branchTree`. Child order inside a node stays in source order. The node index itself is sorted by id so the normalized bytes are deterministic. No branch-annex file is emitted.

`_record.json` carries identity, paths, SHA-256, byte lengths, branch evidence, message counts, and the attachment inventory already present on the normalized model. It does not claim independent verification.

HTML is not an artifact. The baseline also does not create `Conversation.md`, `Conversation.docx`, or either Full Fidelity transcript.

T006 role slots for the four renderer outputs are satisfied only by explicit `Deferred Outputs/*.json` documents. Their media type is `application/json`. They set `htmlEmitted` and `transcriptEmitted` to false and name T032 or T033 as the owner. They are not transcripts and do not make the conversation output-qualified.

SHA-256 uses the repository's existing incremental SHA-256 implementation. No new dependency is added.

The baseline can prepare and stage a T006 transaction. It does not mark that transaction verified, because independent verification remains T038.

## Alternatives

- Occupy the canonical Markdown/DOCX filenames with placeholder JSON. Rejected because those filenames would look like transcripts.
- Drop the four renderer roles from the transaction. Rejected because that would silently weaken the existing T006 contract and REQ-OUT-003/REQ-OUT-004, which remain owned by T032 and T033.
- Implement Markdown or DOCX in this task. Rejected because those are T032 and T033.

## Consequences

- A staged T031 transaction contains real raw and normalized bytes plus explicit non-transcript placeholders.
- Output qualification still requires T032, T033, and T038.
- Non-mapping raw source classes are rejected by this baseline rather than given an invented tree.
- Live automated/programmatic ChatGPT acquisition remains disabled.

## Validation

Unit tests prove raw and normalized readback, stable hashes, same-size corruption detection, original-byte versus canonical-object hash separation, complete branch evidence, absence of HTML, and T006 prepare/stage integration without a verification claim.

## Supersedes / superseded by

ADR-0032 supersedes the Markdown placeholder portion only. DOCX placeholders remain as decided here.
