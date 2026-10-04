# Governed Research Intake

This directory stores immutable, just-in-time research records used by the ChatGPT Backup Manager engineering project.

Rules:

- Every record has a stable `recordId`, source name, source class, version/commit when known, license, evidence locators, relevance, disposition, reason, and specification impact.
- Research is evidence. It does not silently edit or supersede the frozen stable requirement set.
- A specification impact of `approved-change` requires an explicit promotion decision and the exact stable requirement IDs affected.
- Navigator/Indexing Project material remains concept evidence unless separately promoted.
- GPL/AGPL ecosystem code is concept evidence by default. Reuse requires a separate recorded authorization with scope, approver, and approval timestamp.
- Existing `recordId` files are immutable. A conflicting rewrite is rejected.
- `registry.json` is a deterministic projection of the stored records and is validated against their canonical hashes.

Record a source:

```bash
node scripts/record-research.mjs --input path/to/record.json --out-dir research/intake
```

Validate the durable intake:

```bash
node scripts/validate-research-intake.mjs research/intake
```

The validation scripts are governance tools. They do not grant research evidence product authority and do not modify the product requirement baseline.
