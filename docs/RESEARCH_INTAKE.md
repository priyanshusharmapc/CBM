# Research Intake and Provenance

T053 operationalizes the frozen research-governance requirements without turning research into implicit product authority.

## Durable record contract

A research record must preserve:

- stable record ID and capture timestamp;
- source name and source class;
- URL when applicable;
- source version and/or exact commit when known;
- license;
- evidence locators plus a concise evidence summary;
- relevance to the project;
- disposition;
- reason for the disposition;
- specification impact;
- explicit promotion metadata when research is promoted.

The canonical serialized record is hashed with SHA-256. Existing record IDs are immutable. The registry is rebuilt as a deterministic projection and must agree with all stored records.

## Dispositions

`concept-evidence`
: Useful evidence or transferable concept only. No code or specification promotion is implied.

`candidate`
: A candidate that may be evaluated further. It still has no product/specification authority.

`rejected`
: Explicitly rejected, with the reason retained.

`promoted`
: Explicitly promoted by a recorded decision. Promotion metadata is mandatory.

## Specification boundary

Research cannot modify stable requirements by implication.

- `specImpact.kind = none` permits no stable requirement IDs.
- `proposal` may explain a possible future impact but does not change the baseline.
- `approved-change` requires a promoted disposition, an explicit promotion decision, and exact stable requirement IDs.

Any actual future requirement change remains subject to the project's normal governance process.

## License boundary

GPL/AGPL ecosystem sources are retained as concept evidence or rejection evidence by default. A candidate/promoted disposition that could imply reuse is rejected unless an explicit reuse authorization records scope, approver, and timestamp.

This gate is intentionally conservative. Recording a permissive or unknown license also does not by itself authorize product adoption.

## Navigator boundary

Navigator/Indexing Project material contributes transferable conversion/verification concepts by default. It receives no automatic feature or code authority.

## Validation

`scripts/validate-research-intake.mjs` validates every stored record hash, filename, registry entry, disposition/license boundary, and specification-impact boundary.

This governance evidence is release-supporting project evidence, not archive content and not runtime authority.
