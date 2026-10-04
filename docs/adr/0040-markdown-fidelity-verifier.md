# ADR-0040: Independent Markdown fidelity verifier

Status: Accepted

## Context

T039 implements REQ-OUT-012 and REQ-VERIFY-010 after T032 and T038. The Plan selects independent validation through unified/remark-parse + remark-gfm, with math syntax checked where those packages apply. Those three packages were already pinned and unused. T038 reopens bytes but does not parse Markdown. T030 is the completion authority and previously hard-coded T039 as not implemented.

## Stable requirements

- REQ-OUT-012
- REQ-VERIFY-010

No other stable requirement is claimed. REQ-VERIFY-011 and REQ-VERIFY-014 remain T040. REQ-OUT-026 and REQ-TEST-021 remain T037.

## Decision

`src/verify/markdown-fidelity-verifier.ts` parses reopened Markdown bytes with unified 11.0.5, remark-parse 11.0.0, and remark-gfm 4.0.1, all MIT. It does not import `src/render` and does not call the T032 serializer. Pass/fail compares the parsed tree with normalized evidence: fences, tables, links, citations, math spans, assets, artifacts, auxiliary coverage, prompt verbatim text, and opening/middle/trailing message ids.

Math has no separate package. The Plan names unified/remark-parse + remark-gfm and says math syntax is validated where applicable. remark-math is not added. Well-formed `$`, `$$`, `\(`, and `\[` spans from normalized text must survive in parsed text nodes. `$` followed by a digit is not treated as math.

Standard output may omit tool, execution, reasoning, and unknown blocks only when the preservation note is present. Full fidelity must include them. Off-path message ids must not appear. Unresolved citations must not become fabricated link destinations.

T038 still reports `markdownParserVerifierImplemented: false`. T039 is a separate verifier. T030 accepts an optional T039 evidence object and records it. T030 does not parse Markdown, does not import this module, and does not claim T040. If evidence is absent, T030 still does not claim Markdown fidelity and does not newly block clean completion. A supplied failure blocks clean completion.

No dependency was added. No lockfile change.

## Alternatives

- Compare the serializer output to a second call of the same serializer. Rejected. That is blind self-confirmation.
- Add remark-math. Rejected. The Plan does not name that package, and the pinned remark set does not parse math as math nodes.
- Make T030 parse Markdown. Rejected. That would turn the completion authority into a second verifier.
- Block every clean completion until T039 evidence is present. Rejected. ADR-0039 already refused to redefine clean completion around a verifier that was not part of the REQ-COMP set. Evidence can now be supplied; absence still means "not claimed."

## Consequences

- Fence, table, link, math, asset, artifact, and auxiliary mutations fail even when the mutated file is only compared with itself.
- T040 and T037 are not started.
- Rollback is reverting this change. No archive migration is required.

## Validation

Unit tests cover a producer-generated fixture, shortened fences, a broken table, a replaced link, dropped math, dropped asset and artifact identity, dropped full-fidelity auxiliary content, off-path insertion, prompt truncation, and a source scan that forbids render imports.

## Supersedes / superseded by

Does not supersede T032, T038, or T030. Does not start T037 or T040.
