# Archive System Contract Implementation

T002 implements the product's self-describing Archive System contract as deterministic TypeScript artifacts.

## Requirements

Primary task requirements:

- REQ-INT-001
- REQ-INT-006
- REQ-HAR-001
- REQ-HAR-002
- REQ-HAR-005
- REQ-HAR-006

## Generated artifact set

The generator produces 20 artifacts beneath `Archive System/`:

- 10 human-readable guides/register views;
- 4 machine contract/register/lineage files;
- 3 JSON schemas;
- 3 versioned product-local methodology adaptations.

The machine contract is intentionally usable without prior chat history.

## Boundaries

T002 does not write to the filesystem. T056 owns safe archive-root filesystem materialization.

T002 does not create the executable SQLite schema. T011 owns SQLite schema/migrations while respecting the ownership and authority contract established here.

T002 does not enable provider acquisition or network behavior.

## Validation model

`tests/contract/archive-system-contract.test.ts` simulates a fresh harness that receives only the generated artifact collection and verifies that it can discover:

- archive purpose and authority;
- deterministic versus semantic ownership;
- R0-R4 levels and semantic work states;
- safe-write invariants;
- required Archive System files;
- source lineage and methodology bindings;
- live-acquisition disablement.
