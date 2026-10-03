# ADR-0015: Canonical supported-scope inventory reconciliation

Status: Accepted

## Context

T014 implements REQ-DATA-001 through REQ-DATA-006.

The product must inventory General conversations, Project conversations and Project metadata, Project Sources, conversation attachments, and active/starred/archived conversation views while ChatGPT Library remains disabled.

One canonical conversation can appear in several scan surfaces at once. For example, the same source conversation can be discovered through General plus Starred, or Projects plus Archived. Scope membership, display title, filesystem path, producer, and browser-private state are not canonical identity.

T003 already establishes canonical Project/conversation/Project Source identity. T009 already establishes immutable logical attachment identity. T014 must reuse those authorities instead of inventing inventory-local IDs.

## Decision

### Supported scopes

The supported conversation scan scopes are:

- General;
- Projects;
- Starred;
- Archived.

Library is disabled by the current product requirements. A Library observation is excluded and reported as `LIBRARY_DISABLED`; it does not become a conversation, Project, Source, or attachment inventory record.

### Canonical deduplication

Inventory reconciliation groups observations by canonical identity:

- Project by T003 Project identity;
- conversation by T003 conversation identity;
- Project Source by T003 Project Source identity;
- conversation attachment by T009 logical `assetId`.

Display names/titles and scope memberships are retained as metadata. Two records with the same display name but different canonical IDs remain distinct.

### Overlapping scope state

Conversation scope membership is many-to-one with canonical conversation identity.

A reconciled conversation stores every observed supported scope. The read projection exposes:

- active: observed in the General or Projects active listing during that inventory pass;
- starred: observed in Starred;
- archived: observed in Archived.

These flags are observations, not mutually exclusive inferred truth. In particular, active is not defined as the logical inverse of archived. This avoids silently resolving overlapping or temporally inconsistent source observations.

### Project relationships

A Projects-scope conversation observation requires a Project identity. A General-scope observation cannot claim Project membership.

Starred or Archived observations may include Project context when the source exposes it. If the same canonical conversation or Project Source is observed against more than one Project identity in one reconciliation pass, T014 preserves the relationship set and emits an explicit conflict. It does not guess which relationship is authoritative.

### Project metadata

Project metadata is preserved as JSON-compatible source metadata and is not promoted into identity. Equivalent metadata objects with different key ordering deduplicate deterministically. Distinct metadata snapshots are retained rather than overwritten.

### Attachments

Conversation attachment observations reuse T009 logical asset identity. Repeated observations of the same logical asset collapse while same-name distinct logical assets remain distinct. The inventory preserves every referencing conversation identity.

### Persistence boundary

T014 is a pure domain reconciliation layer. It does not create a second SQLite schema or accepted-state authority.

The existing T011 schema already contains Projects, conversations, Project Sources, assets, and conversation-asset relationships. Later ingestion/orchestration tasks can project reconciled inventory into their canonical transaction/index workflows.

## Consequences

- overlapping scan surfaces cannot duplicate logical conversations;
- scope membership cannot change canonical identity;
- same-title/different-ID conversations remain distinct;
- Project metadata is preserved without guessing semantic field meaning;
- Library cannot leak into supported inventory through a generic scan result;
- contradictory Project relationships remain visible for later resolution;
- inventory counts are counts of unique canonical records plus independent scope projections, so scope counts need not sum to the unique conversation total;
- no provider request, network behavior, filesystem mutation, or accepted-state promotion is introduced by T014.

## Boundaries

T014 does not:

- acquire ChatGPT inventory from the network;
- normalize conversation rich content, owned by T015;
- parse official exports, owned by T016;
- make Library supported;
- decide deterministic candidate acceptance or transaction promotion;
- persist source observations outside later canonical ingestion/index workflows.

## Validation

Qualification proves:

- General plus Starred observations for one canonical conversation reconcile to one record;
- Projects plus Archived observations for one canonical conversation reconcile to one record with Project membership;
- same title with different canonical IDs remains distinct;
- Project metadata with reordered JSON keys deduplicates;
- Project Sources deduplicate by canonical Source identity;
- attachments deduplicate by T009 logical asset identity while same-name distinct logical assets remain distinct;
- Library observations are excluded and reported;
- explicit Library scope selection fails closed;
- contradictory Project relationships become conflicts rather than silent guesses;
- Archive System machine/human contracts publish the same supported-scope rules.

Live automated/programmatic ChatGPT acquisition remains disabled.
