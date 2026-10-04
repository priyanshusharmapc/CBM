# ADR-0034: Shared human-readable active path

Status: Accepted

## Context

T034 implements the shared human-readable behavior for the T032 Markdown renderer and the T033 DOCX renderer. T032 and T033 are on main. Both already emit standard and full-fidelity files from the normalized model. They did not select the provider active path, number messages, build a Prompt Index, or present timestamps.

The Plan does not add a dependency for this task. Markdown stays project-owned. DOCX stays dolanmiu/docx 9.8.1. No second renderer is introduced. T035 Deep Research event serialization, T036 share copy, T038 verification, and T030 are out of scope.

## Stable requirements

- REQ-OUT-007
- REQ-OUT-009
- REQ-OUT-018
- REQ-OUT-019
- REQ-OUT-020
- REQ-OUT-021
- REQ-OUT-022
- REQ-OUT-025

## Decision

`src/render/human-readable-path.ts` is the only path projection. Both renderers call it. Neither imports the other.

When `sourceExtras.branchTree` has a non-empty `currentNodeId` and an array of non-empty `activePathNodeIds`, that array is the provider-designated active path. A message is on the path when `sourceExtras.sourceNodeId` equals a path node, or, if that field is absent, when `messageId` equals a path node id. Path order is the active-path order. Off-path and unlinked messages are omitted from both human-readable profiles. The omission lists every omitted message id and states that the full content remains in Normalized Conversation.json. Normalized JSON is not filtered.

If branch evidence is absent, the active path is not designated. If branch evidence is present but not usable, the active path is unknown. In both cases no path is invented and normalized message order is kept.

Message numbers are 1-based and sequential over the rendered messages. They are identical in standard and full-fidelity output because profile filtering removes blocks, not messages. An exchange starts at 1. A later user message starts a new exchange only when the previous rendered message is not a user message. Consecutive user messages stay in the same exchange. No blank assistant message is inserted.

The Prompt Index follows title and metadata and precedes the transcript. It includes every rendered user message. Each text block is copied in full: a Markdown fence whose delimiter is longer than any backtick run in that block, or DOCX paragraphs that keep every line, including blank lines. There is no character cap, summary, keyword extraction, or ellipsis. A user message with no text block is labeled `Prompt text: absent`. Navigation is a jump link or an internal hyperlink to a stable message anchor. The link text is not a substitute for the prompt.

Timestamps are read only from `createTime` or, if that key is absent, `create_time`, and the same pair for updates, on the message and on the conversation extras. A finite number is shown as the source number plus a UTC instant derived from those seconds and labeled as derived. A non-empty string is shown exactly and is not parsed into another time. Null, missing, or any other JSON type is `unknown`. Conversation timestamps are not copied onto messages. DOCX package timestamps stay on the fixed archive clock from T033 and are not message timestamps.

DOCX bookmarks use `BookmarkStart` and `BookmarkEnd` with the message number as the numeric id. The docx package's process-global bookmark counter is not used, because it would make the same input hash differently across calls. OOXML-illegal characters are still replaced with U+FFFD in DOCX only. Markdown keeps those characters inside the verbatim fence.

## Alternatives

- Filter inside each renderer separately. Rejected because the task requires one shared path.
- Treat the normalized message array as the provider path whenever branch evidence is missing. Rejected because that would invent a designation.
- Drop messages when branch evidence is malformed. Rejected because that would discard accepted text without a usable path.
- Insert blank assistant messages so roles alternate. Rejected by REQ-OUT-019.
- Truncate the Prompt Index or preview long prompts. Rejected by REQ-OUT-020 and REQ-OUT-025.
- Parse string timestamps into UTC. Rejected because a failed or ambiguous parse would fabricate a time.
- Use the `Bookmark` helper. Rejected because its numeric ids come from a process-global counter and break byte stability.

## Consequences

- Human-readable transcripts follow the designated path when the normalized model carries one. Off-path text remains in Raw and Normalized JSON.
- Standard and full-fidelity files both have the Prompt Index, message numbers, exchange numbers, and the same timestamp lines.
- T035 still owns Deep Research activity serialization. T038 and T040 still own independent verification. This task does not mark output verified.
- Live automated/programmatic ChatGPT acquisition remains disabled.

## Validation

Unit tests cover a branch fixture, consecutive user messages, a multi-thousand-character prompt, absent and string timestamps, a numeric source timestamp with its derived UTC label, unusable branch evidence, and byte-identical DOCX. They also prove off-path prompt text is absent from both renderers.

## Supersedes / superseded by

Supersedes the T032 and T033 decisions to defer active-path selection, numbering, the Prompt Index, and timestamp presentation. Does not supersede Markdown or DOCX generation. The decision to leave Deep Research activity and full-fidelity event serialization to T035 is superseded by ADR-0035. Does not supersede independent verification.
