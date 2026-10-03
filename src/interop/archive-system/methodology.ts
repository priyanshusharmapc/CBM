export const METHODOLOGY_ADAPTATIONS = {
  "Archive System/methodology/canonical-semantic-document-authoring.md": `# Product-Local Adaptation: Canonical Semantic Document Authoring

Adaptation version: 1.0.0
Source register ID: kb:canonical-semantic-document-authoring

The governing methodology treats R0-R6 as semantic resolution levels, never as project-domain ownership labels.

For ChatGPT Backup Manager semantic projections:

- R0 is the Semantic Identity Title.
- R1 is the Compressed Canonical Index.
- R2 is the Canonical Single-Sentence Essence.
- R3 is the Canonical Paragraph.
- R4 is the One-Page Mental Model.

R5 and R6 remain part of the full upstream methodology, but this product's conversation semantic contract allocates R0-R4 only.

Semantic projections are derived from accepted source evidence and must remain bound to the exact source revision/fingerprint they describe.
`,

  "Archive System/methodology/master-file-table-methodology.md": `# Product-Local Adaptation: Master File Table Methodology

Adaptation version: 1.0.0
Source register ID: kb:mft-methodology

The product separates physical truth from semantic projection.

Physical truth includes durable accepted files, canonical identities, relative paths, hashes, revision history, completeness, verification, and the deterministic index state needed to find them.

Semantic projection improves navigation and understanding but is not a substitute for source truth.

Indexes and semantic summaries are reconnaissance/navigation surfaces. When currentness or mutation authority matters, bind decisions to the accepted source identity, revision, and fingerprint.

A stale semantic projection may still be historically correct for its own revision. It must not authorize mutation of a newer deterministic state.
`,

  "Archive System/methodology/master-file-table-operating-contract.md": `# Product-Local Adaptation: Master File Table Operating Contract

Adaptation version: 1.0.0
Source register ID: kb:mft-operating-contract

Every semantic projection is revision-bound.

CURRENT means the projection is bound to the current accepted revision/fingerprint.

STALE means a newer accepted deterministic revision exists. The older projection remains historical but cannot be treated as current mutation authority.

Missing, pending, claimed, failed, and blocked states are explicit work states, not reasons to invent semantic content.

A harness must prove source binding before writing semantic state and must re-read after the write. Deterministic ownership boundaries remain intact even when the harness is an equal contract-conforming participant.
`,
} as const;
