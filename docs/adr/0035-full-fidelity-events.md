# ADR-0035: Deep Research and full-fidelity event serialization

Status: Accepted

## Context

T035 implements REQ-OUT-023 and REQ-OUT-024 after T034 is on main. T032 and T033 already render standard and full-fidelity files from the normalized model. T034 already selects the active path, numbers messages, and builds the Prompt Index. Those tasks deferred Deep Research activity and the full-fidelity event policy.

The Plan does not select a new dependency for this task. Markdown stays project-owned. DOCX stays dolanmiu/docx 9.8.1. No HTML is introduced. T036, T037, T038, and T030 stay out of scope.

## Stable requirements

- REQ-OUT-023
- REQ-OUT-024

## Decision

`src/render/fidelity-events.ts` is the only profile and Deep Research projection. Both renderers call it. Neither imports the other.

Standard inclusion stays the T032 set: text, code, attachments, images, audio, video or realtime references, citations, search/source groups, artifacts, and Deep Research. Tool calls, tool results, execution output, provider-exposed reasoning summaries, and unknown blocks stay out of standard output, with the existing preservation note. Non-message objects stay full-fidelity only. Search/source groups stay in both profiles because T032 already included them and the spec puts citations and source lists in standard output.

A Deep Research report string is split, in source order, into ATX headings, fenced code, and the remaining prose. Headings and code are not escaped into ordinary prose. Tables and math that remain in prose use the existing renderer paths. Citation and source identities are rendered in both profiles and never receive an invented URL. No required report text is truncated.

Full Fidelity additionally labels activity regions taken from the raw payload in key order. A key qualifies only when its normalized name is one of: activity, activities, search, searches, searchactivity, searchresults, tool, tools, toolactivity, technical, technicalactivity, event, events, step, steps, panel, panels, timeline, timelines, sourceactivity, researchactivity. Each region is the complete canonical JSON of that value. Other payload fields, including bookkeeping flags and ids, are not given separate prose lines. The whole raw payload remains one technical JSON block in Full Fidelity, and also in standard output when the report content string is null, so an unrecognized structure is not dropped. That is the T032 rule for a payload that is the only body.

Full Fidelity also renders, in normalized block order, tool calls, tool results, execution output, searches, provider-exposed reasoning summaries, artifacts, multimodal references, system-role text already on the active path, explicit unknown blocks, and non-message objects. Hidden or private chain-of-thought is not read. The normalized model already rejects those blocks. No timestamp is created.

## Alternatives

- Keep the Deep Research body as one escaped paragraph or one DOCX paragraph. Rejected because REQ-OUT-023 requires headings, tables, and code.
- Treat every raw-payload key as an activity region. Rejected because REQ-OUT-024 says raw bookkeeping flags and ids need not become prose.
- Drop the full payload JSON after splitting known activity keys. Rejected because an unrecognized structure would be omitted.
- Remove search groups or system-role text from standard output. Rejected because that would change the T032/T034 suppression rules. The spec puts source lists in both profiles and does not require system text to be deleted from standard output.
- Add a parser dependency. Rejected. The Plan does not select one for this task.

## Consequences

- Standard and Full Fidelity both show the Deep Research report, its code, tables, headings, and sources.
- Full Fidelity shows labeled activity regions plus the previous auxiliary events, without removing them from Normalized JSON.
- Output qualification still requires independent verification. This task does not mark output verified.
- Live automated/programmatic ChatGPT acquisition remains disabled.

## Validation

Unit tests cover report headings, tables, and fenced code in both profiles; a long activity string only in Full Fidelity; source order of activity keys, tools, execution, search, reasoning, artifacts, images, and unknown blocks; a payload-only report kept in standard output; bookkeeping left out of standard prose; and byte-identical DOCX.

## Supersedes / superseded by

Supersedes the T032, T033, and T034 decisions to defer Deep Research activity and full-fidelity event serialization. Does not supersede path selection, numbering, the Prompt Index, or independent verification.
