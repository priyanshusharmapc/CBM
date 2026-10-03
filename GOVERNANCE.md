# Governance

## Authority domains

### Google Drive governance authority
Owns product intent and lifecycle governance:

- Constitution and canonical specification;
- stable `REQ-*` registry;
- Clarify;
- Plan;
- Checklist;
- future Tasks and Analyze records;
- architecture/product decisions;
- lifecycle validation evidence.

### GitHub implementation authority
Owns:

- source code;
- build configuration;
- dependencies;
- tests;
- implementation ADRs;
- issues and pull requests;
- implementation evidence;
- release tags and artifacts.

## Decision classes

### Product decision
Changes externally observable behavior, safety invariants, data semantics, supported scope, archive authority or release criteria.

Must be resolved in the canonical Drive governance workspace.

### Implementation decision
Chooses a mechanism that satisfies existing product requirements without changing their meaning.

May be recorded in `docs/adr/` and linked to the relevant requirements.

### Operational decision
Concerns repository workflow, test environment, branch policy or release mechanics.

May be maintained in GitHub unless it changes product guarantees.

## Conflict resolution

If GitHub and Drive disagree:

1. stop mutation;
2. identify whether the conflict is product or implementation scope;
3. treat the stable Drive requirement as product authority;
4. reconcile GitHub documentation/code;
5. record any durable implementation decision;
6. update lifecycle evidence if the conflict exposed a validation gap.

## Maintainer responsibilities

Maintainers should:

- preserve private data;
- enforce lifecycle gates;
- require requirement traceability;
- keep main reviewable and reproducible;
- reject hidden product-scope changes in implementation PRs;
- preserve evidence of important failures and repairs.
