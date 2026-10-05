# ChatGPT Backup Manager

Private, local-first ChatGPT backup and archive manager designed around deterministic revision safety, verified human-readable exports, portable SQLite indexing, and human/AI maintainability.

> **Lifecycle status:** Specify complete -> Clarify complete -> Plan independently audited complete -> Checklist complete -> Tasks complete -> Analyze complete -> **Implementation complete / private-internal release-ready**.
>
> **Revalidated 2026-10-05: 57/57 tasks remain accepted-complete and 197/197 stable requirements remain covered. PR #131 repaired the post-convergence production-entrypoint reachability gap and strengthened T055 so release readiness requires the built userscript production path. Its repaired merge candidate passed the complete chain in CI `37290863073`. Release authority remains exact-current-HEAD evidence, not this prose. Public release is not authorized.** Live automated/programmatic acquisition remains hard-disabled.

## What this project is

ChatGPT Backup Manager is being designed as a resilient local archive system for ChatGPT conversations, Projects, attachments, source material, and derived human-readable outputs.

The frozen product baseline currently defines:

- deterministic anti-downgrade revision safety;
- complete Raw and Normalized JSON representations;
- Standard Markdown and DOCX;
- Full Fidelity Markdown and DOCX;
- portable `Index/Archive Index.sqlite`;
- accepted revision history and rejected-candidate preservation;
- crash-safe per-conversation commits;
- external harness interoperability;
- source-bound semantic R0-R4 projections;
- optional Offline Reader and sanitized troubleshooting packages;
- synthetic and browser/userscript-manager qualification;
- strict privacy, recovery, verification, and compliance boundaries.

The stable specification registry contains **197 unique requirements with 0 duplicate definitions**.

## Authority model

This project intentionally uses two persistent systems with different responsibilities:

| System | Canonical authority |
| --- | --- |
| **Google Drive** | Product requirements, Specify, Clarify, Plan, Checklist, future Tasks/Analyze records, architecture/governance decisions, validation evidence |
| **This GitHub repository** | Implementation source, tests, build tooling, implementation documentation, PR/issue history, release artifacts |

Do not maintain two editable source trees.

Google Drive project root:

- `StartupWork / Active Work Code / ChatGPT Backup Manager - Local-First Rebuild`
- Drive folder ID: `1LAJQ7qvIbJJ-idBNP7HCMUo-_IcugSRI`

Completed Checklist:

- Drive ID: `11KRrhcYLTOcmOVHe4SMWttB0brbiBnBR5-GINbHIqLg`
- 40/40 reviewer-owned requirements-quality criteria satisfied
- CHK008 and CHK037 exposed requirements-quality gaps and were repaired before closure

Completed Tasks and Analyze:

- Tasks Drive ID: `1FKNdtRtV6eEcJV141JcVOBnLjvankvtHYwmCTBYaNUg`
- 57 unique tasks, 197/197 primary stable-requirement coverage, 0 dependency cycles
- Analyze Drive ID: `16uolbVauBEik2Y0vDiLUrV0mo27lKBcRh53yKnOftuY`
- Analyze: COMPLETE / PASS after four repaired cross-artifact findings
- T001: COMPLETE and validated through GitHub Actions
- T002: COMPLETE and validated through GitHub Actions, PR #5
- T003: COMPLETE and validated through GitHub Actions, PR #6
- T004: COMPLETE and validated through GitHub Actions, PR #7
- T005: COMPLETE and validated through GitHub Actions, PR #8
- T056: COMPLETE and validated through GitHub Actions, PR #9
- T011: COMPLETE and validated through GitHub Actions, PR #10
- T006: COMPLETE and validated through GitHub Actions, PR #11
- T007: COMPLETE and validated through GitHub Actions, PR #12, merged main `2a92a8afc9fd3f36708c0c6cc6aa9296dbcbb6c5`
- T008: COMPLETE and validated through GitHub Actions, PR #14, merged main `d85d7957a967425334198d855ee24e927e13b77d`
- T009: COMPLETE and validated through GitHub Actions, PR #16, merged main `509fe2d207151a3db51d442c806b00e1a7ca3b71`
- T010: COMPLETE and validated through GitHub Actions, PR #18, merged main `32070a3a49339c1fc0ed5f9649c3d3b4355cbbbf`
- T012: COMPLETE and validated through GitHub Actions, PR #20, merged main `fb462bfe404a290833f1f0ea8cc04c2144292c77`
- T013: COMPLETE and validated through GitHub Actions, PR #22, merged main `229f766900c5e1a5b979e2c3603c6622b0054ad9`
- T014: COMPLETE and validated through GitHub Actions, PR #25, merged main `ea428dbb009e7293983c3834c207b250301b37f1`
- T015: COMPLETE and validated through GitHub Actions, PR #27, merged main `c1ddff04adfe0026afb29c8cae31f76b11f792ca`
- T016: COMPLETE and validated through GitHub Actions, PR #29, merged main `d88703271fb068febae6255b81276d02900bdeb1`
- T017: COMPLETE and validated through GitHub Actions, PR #31, merged main `b3e3d9c84af69637459fd0a1c8be9d97e30d3014`
- T018: COMPLETE and validated through GitHub Actions, PR #33, merged main `63f235249c4ac6e9d7a5099565b1280a356d3664`
- T019: COMPLETE and validated through GitHub Actions, PR #35, merged main `6979ab340d7571ed0879baa906adc892a07dbfa3`
- T020: COMPLETE and validated through GitHub Actions, PR #37, merged main `91ef983f1e8d9d8d24376b85c0002e8f8de25036`
- T021: COMPLETE and validated through GitHub Actions, PR #39, merged main `cdfcf2518b6f3a0faf1815c580425062b1372066`
- T057: COMPLETE and validated through GitHub Actions, PR #41, merged main `c99107ca797173f0fd02556dafb346538cae2d32`
- T022: COMPLETE and validated through GitHub Actions, PR #43, merged main `91e14ed0b68859b1073bdbed2fd15f6700dd1440`
- T023: COMPLETE and validated through GitHub Actions, PR #45, merged main `07368a6b5c62518c3d312dc873a3e118d3aab935`
- T027: COMPLETE and validated through GitHub Actions, PR #47, merged main `5a0ac50573bcd06526db67b0e1d0451a96e15256`
- T024: COMPLETE and validated through GitHub Actions, PR #49, merged main `cfa56c8ebe6450243243311bfd6e7bf1186f82bf`
- T025: COMPLETE and validated through GitHub Actions, PR #51, merged main `e10c63bd2bdda50322de795f6eb6e07c25594ee2`
- T026: COMPLETE and validated through GitHub Actions, PR #53, merged main `8574b410ecf97dcffc2f2d061a95aec00dbfbf50`
- T028: COMPLETE and validated through GitHub Actions, PR #55, merged main `8453bc963294b0d64bbd31ef032f61b33ad7d294`
- T029: COMPLETE and validated through GitHub Actions, PR #57, merged main `3b2a64ae9ea3430da3e267ff653fe3e801e59f29`
- T030: COMPLETE after integrity repair PR #83, merge `120aa2c47f360f24cb9af273f08de893888d21bf`, corrected CI `37205309726` success. Missing or incomplete mandatory T039/T040 evidence now blocks clean-complete without being mislabeled as missing output.
- T038: COMPLETE after integrity repair PR #81, merge `045dc4c3566953ddf50181ff292d9e2ca409176d`, CI `37204943159` success. Independent DOCX expected-text verification now preserves valid supplementary Unicode and detects mutation.
- T031: COMPLETE and validated through GitHub Actions, PR #59, merged main `936e3b93056dd1f59579f91862e8ff4d73179bc2`
- T032: COMPLETE and validated through GitHub Actions, PR #61, merged main `09515e352f89b7cba61a8a0b3e4ef7b1676114e9`
- T033: COMPLETE after integrity repair PR #80, merge `ee4353c339093a8cb20361e3888ee5d3a6c4dab8`, CI `37204847039` success. Valid supplementary Unicode is preserved and deterministic DOCX global shims are restored before async ZIP settlement.
- T034: COMPLETE and validated through GitHub Actions, PR #65, merged main `bef1736a9e7a571be6e4c2f23200f7fd4b1464e5`
- T035: COMPLETE and validated through GitHub Actions, PR #67, merged main `b2065580a0019190704ad14e9a3c74085cfa02d3`
- T036: COMPLETE and validated through GitHub Actions, PR #69, merged main `2a0ba756047463f6bfbc7f01c043d25c4a9fdbe4`
- T039: COMPLETE and validated through GitHub Actions, PR #75, merged main `3ef24fda02ff6599ac493f9a0b5eddfda00b56bc`. Independent remark parse with pinned unified 11.0.5, remark-parse 11.0.0, and remark-gfm 4.0.1. Does not import the Markdown producer. T039 does not claim T040 success.
- T040: COMPLETE after integrity repair PR #82, merge `709b9f2234d9272026be5fa7938de38c92724520`, CI `37205056543` success. Independent semantic and docx-preview paths now verify ordinary message prose including assistant text.
- T037: COMPLETE and validated through PR #85, corrected CI `37207584897`, merged main `dbf34eb5239750532ed4a266637597c93f771a4c`.
- T041: COMPLETE and validated through PR #87, corrected CI `37208156601`, merged main `681f55a032bb4d89c4ab83992e4ce14cb73bfd03`.
- T052 and T053 are accepted-complete. T052 additionally includes canonical lease-protocol hardening from PR #103.

See [docs/DRIVE_GITHUB_AUTHORITY.md](docs/DRIVE_GITHUB_AUTHORITY.md).

## Current repository state

This repository completed the full implementation lifecycle through T055 final convergence and the subsequent production-entrypoint reconciliation. The current accepted-complete count is 57/57.

Present now:

- project README and repository map;
- human contribution and governance guidance;
- AI operating instructions;
- security model and support policy;
- testing and release strategy;
- requirement traceability rules;
- issue and pull request templates;
- current lifecycle/status documents;
- strict TypeScript/ES2022 source scaffold;
- exact `package.json` and `package-lock.json` dependency state;
- deterministic esbuild userscript bundling;
- Vitest unit-test harness;
- GitHub Actions CI using `npm ci`;
- T001 scaffold verification that rejects network primitives and requires live acquisition to remain disabled;
- T002 `interop/archive-system/` self-describing Archive System generator, extended by T013 to 23 versioned human/machine artifacts including the external-harness protocol and schema;
- fresh-harness contract tests proving archive authority, deterministic/semantic ownership, R0-R4 work state, safe-write rules, source lineage, and live-acquisition disablement can be recovered without chat context;
- T003 canonical Project/conversation/Project Source identity types, producer-neutral identity equality, path-reorganization classification, and browser-local-state non-authority tests;
- T004 pure archive path planner covering General/Project hierarchy, Windows-safe title sanitation, attachment prefixes, Project Sources/Attachments, conversation Revisions, full descendant path budgeting, collision suffix headroom, and identity-aware pending collision detection.
- T005 pure collision resolver covering same-identity update routing, exact ten-second decision-window state, safe non-overwriting manual/timeout Version N allocation, persistence-ready resolution records, final-results summaries, and the matching Archive System collision policy.
- T056 capability-gated filesystem adapter covering user-selected writable roots, strict archive-relative path safety, bounded local I/O, capability qualification, non-authoritative handle caching, and verified .next/.prev replacement/recovery evidence.
- T011 canonical SQLite Archive Index covering schema version 1, deterministic rebuild, hierarchy/read-only projections, real SQLite WASM import/export, and canonical external index staging.
- T006 durable per-conversation transaction promotion covering PREPARED through COMMITTED/ABORTED/RECOVERY_REQUIRED, guarded accepted-base checks, staged deterministic artifacts, SQLite promotion, commit evidence, and crash recovery.
- T007 adds distinct observation/revision/increment/repair/rejection accounting and reconstructable accepted/rejected ledger evidence over the existing SQLite schema.
- T008 snapshots the prior accepted Raw before destructive promotion, cleans obsolete replacement evidence only after COMMITTED, and prunes aged-out Raw bytes only after commit/verification/semantic-cue closure while preserving revision manifests and SQLite ledger metadata.
- T009 implements immutable logical attachment identity, fail-closed same-ID hash-drift handling, revision reuse, and optional SHA-256 physical deduplication.
- T010 provides optional derived streaming Zip64/split-volume packaging with 2 GiB default parts, per-part SHA-256 evidence, complete/partial manifests, and visible failure on missing or conflicting parts.
- T012 implements revision/fingerprint-bound semantic work slots, guarded R0-R4 writes, provenance, historical semantics, deterministic lag projection, and failed/blocked work state without allowing semantic producers to mutate deterministic archive authority.
- T013 publishes a language-neutral external-harness protocol for validate/render/path/collision/index/integrity/semantic/verification operations, enforces producer-neutral ownership rules, and independently qualifies ordinary-schema harness output recognition.
- T014 reconciles supported General/Projects/Starred/Archived inventory by canonical identity, preserves Project metadata/Sources and T009 logical attachments, reports ambiguous Project relationships, and excludes disabled Library observations.
- T015 defines typed rich-content blocks, explicit non-message objects, citation diagnostics, raw unknown/future preservation, provider-exposed reasoning-summary handling, and fail-closed hidden/private chain-of-thought/readback behavior.
- T016 ingests user-supplied official exports from ZIP, extracted folders, or conversation JSON through the T003/T015 source-neutral candidate boundary, supports numbered shards, bounded random-access ZIP reads, complete mapping branches, related asset catalogs, and no provider network requests.
- T017 classifies every ingestion source as structured-complete, structured-partial, DOM-fallback, manual-recovery, or unknown; persists trust/completeness evidence; prevents renderer-based completeness upgrades; and allows verified recovery input only into the ordinary T018 acceptance path.
- T018 deterministically classifies identical, strict-continuation, safe-enrichment, valid-repair, stale-truncated, wrong-identity, divergent, and uncertain candidates; preserves accepted state on every unsafe class; requires deterministic evidence for replacement decisions; and treats remote disappearance as preserve-local, never delete.
- T019 proves page/cursor/byte progress and explicit terminal exhaustion, and converts repeated/opaque cursor cycles, chain mismatch, non-progress, malformed pages, exhausted bounds, uncertain termination, and aborts into INCOMPLETE evidence.
- T020 persists durable cross-run problem/HTTP-5xx state over the canonical SQLite `problems` table, retaining append-only occurrence/recovery history, Project/title/archive context, affected runs/attempts, and non-authoritative mobile-recovery hypotheses.
- T021 routes all four top-level workflows through one canonical object engine with fixed T014/T018/T006 ownership, shared required output and verification rules, per-conversation isolation, filesystem-first Recovery selection, and no mode-specific archive authority.
- T057 adds a separate bounded local-processing Worker lane with Plan default concurrency 2 and hard supported cap 4, local SHA-256/T015 normalization handlers, cancellation/failure task-state propagation, dedicated SQLite-worker separation, and zero provider/network or archive-mutation authority.
- T022 reconstructs resumable T021 run state read-only from canonical SQLite and keeps startup/reload remote admission blocked until an explicit foreground-user Resume command mints a run-bound authorization for later T023 scheduler use.
- T023 centralizes every permitted provider-facing read behind one runtime-branded scheduler admission, fixes provider concurrency at one, holds the slot through late cancellation settlement, and leaves T057 local processing as a separate lane.
- T027 establishes one versioned settings authority with visible effective controls, persistence/reload, migration/reset, immutable safety controls, and explicit runtime consumers for every exposed setting.
- T024 enforces scheduler-native start-to-start pacing, deterministic injected jitter, bounded adaptive slowdown, settings-bound phase timeouts, and finite caller timeout while retaining the physical provider slot until executor settlement.
- T025 implements Retry-After parsing, global 429 cooldown, bounded immediate/deferred retry budgets, and unrelated-work continuation.
- T026 hard-blocks live automated/programmatic acquisition in the current release, requires a future service-surface-specific auditable permitted basis before implementation could be reconsidered, forbids protective-measure bypass, and excludes personal ChatGPT accounts from qualification.
- T028 implements archive-visible forensic NDJSON, a concise Run Summary front, immutable run-attempt history, explicit loss accounting/logger health, 64 MiB segment rotation with SHA/range continuity, quiescent final reconciliation, and the T029 payload-transform hook.
- T029 enforces mandatory final privacy scrubbing before forensic persistence, summarizes routine bodies by size/SHA-256, builds a content-free Compatibility/Troubleshooting Bundle with keyed pseudonyms/coarse environment and endpoint shapes, and keeps share-copy redaction derived, review-required, and non-canonical.
- T031 writes source-faithful Raw JSON and deterministic Normalized JSON with complete branch/tree evidence and SHA-256 record metadata, and emits no HTML.
- T032 writes deterministic `Conversation.md` and `Conversation - Full Fidelity.md` with a project-owned serializer. T033 writes `Conversation.docx` and `Conversation - Full Fidelity.docx` with direct structural OOXML via docx@9.8.1, not HTML and not an HTML conversion. T034 applies one shared active-path projection to both Markdown and DOCX, with message and exchange numbers, a full Prompt Index that is not truncated, and source timestamps only when present. Absent timestamps are not fabricated. T035 applies one shared event projection for Deep Research and full-fidelity events across Markdown and DOCX. Standard and Full Fidelity both carry Deep Research report structure; Full Fidelity adds activity regions and auxiliary events in source order; standard keeps the T032 auxiliary suppression. No HTML, no fabricated timestamps, no private chain-of-thought, and no T040 verifier are included. T036 writes a derived, non-canonical share copy from accepted Markdown through T029 and a read-only offline reader. Redaction is heuristic and incomplete. Neither output is archive authority or a completeness upgrade. No live acquisition and no T037 regeneration are included. T038 reopens the canonical bytes, recomputes SHA-256, and ignores producer verificationStatus. It does not import render modules and does not implement T039, T040, or T030. T030 is the only final completion authority. Axes stay separate. Pending, retry, partial, missing-asset, and logger-failed runs cannot become clean complete. Output presence does not claim T039 Markdown fidelity or T040 DOCX package verification. T039 is complete. It uses an independent remark parse and does not import the Markdown producer. T039 can be supplied to T030 as evidence. T030 does not parse Markdown, and absence of that evidence still does not claim T039 success. T040 is complete. It inspects OOXML packages with zip.js, semantic text and tables with mammoth, and rendered text with docx-preview, and does not import the structural DOCX producer. LibreOffice and Google Docs were not executed and are not claimed. T040 can be supplied to T030 as evidence. T030 does not inspect DOCX packages, and absence of that evidence still does not claim T040 success. T037 is COMPLETE and the production engine requires independently verified downstream regeneration before accepted replacement promotion.

The current built userscript is actionable for the supported local/manual, user-supplied paths: Full Export, Incremental Sync, Current Thread, and Recovery all execute through one canonical production composition. Live automated/programmatic ChatGPT acquisition remains IMPLEMENTATION_BLOCKED and no provider-network acquisition path is enabled.

## Implementation shape

The completed implementation retains the dependency-owned source structure established by the task graph:

```text
src/
  bootstrap/
  ui/
  application/
  scheduler/
  ingest/
  domain/
  archive/
  filesystem/
  index/
  render/
  verify/
  logging/
  security/
  interop/
  workers/

tests/
  unit/
  contract/
  integration/
  property/
  suite-a/
  suite-b/
  crash-recovery/
  conversion/
  visual/
  fixtures/

scripts/
vendor/
dist/
```

The Plan currently selects strict TypeScript/ES2022, an esbuild-based userscript pipeline, official SQLite WASM, direct OOXML DOCX generation, independent Markdown/DOCX verification, and bounded local archive processing. These are implementation decisions subordinate to the frozen requirements.

## Development lifecycle

The repository must follow this gate order:

```text
Specify
  -> Clarify
  -> Plan
  -> Checklist
  -> Tasks
  -> Analyze
  -> Implement
  -> Verify
  -> Release
```

Current stage: **Implementation complete / private-internal release-ready**.

Current audited state: 57/57 tasks accepted-complete. Strengthened T055 requires hash-bound built-userscript production-entrypoint evidence in addition to the 197/197 requirement closure, mandatory-task fixpoint, no-P0/P1 blocker check, T049 exact-candidate release evidence, T054 release freshness, Suite A/B, rendered visual, cross-reader, privacy/security/compliance, and limitation checks. The product is PRIVATE_INTERNAL_RELEASE_READY when those exact-current-HEAD gates pass. Public release is not authorized. Google Docs remains not executed/not claimed, and only Chromium + Violentmonkey 2.49.0 is browser/manager-qualified. Live automated/programmatic ChatGPT acquisition remains IMPLEMENTATION_BLOCKED.

See [docs/DEVELOPMENT_LIFECYCLE.md](docs/DEVELOPMENT_LIFECYCLE.md).

## For humans

Start here:

1. Read this README.
2. Read [STATUS.md](STATUS.md).
3. Read [docs/DRIVE_GITHUB_AUTHORITY.md](docs/DRIVE_GITHUB_AUTHORITY.md).
4. Read [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).
5. Read [CONTRIBUTING.md](CONTRIBUTING.md).
6. Before code work, confirm the current lifecycle gate in Google Drive.

## For AI agents

Read [AGENTS.md](AGENTS.md) first.

The short rule is:

> Never infer that GitHub documentation supersedes the Drive requirements. GitHub owns implementation; Drive owns product intent and lifecycle governance.

AI agents must inspect live repository state before mutation, preserve unexplained human changes, and persist meaningful implementation outcomes in the repository and relevant Drive control surfaces.

## Security and privacy

This software is intended to handle highly sensitive conversation archives.

Core rules include:

- no secrets committed to Git;
- no personal ChatGPT account used for destructive qualification;
- no bypass of rate limits or protective measures;
- no live automated/programmatic extraction unless the exact service surface has a documented permitted basis;
- no troubleshooting bundle that silently contains conversation bodies, credentials, signed URLs, or private absolute paths.

See [SECURITY.md](SECURITY.md) and [docs/SECURITY_MODEL.md](docs/SECURITY_MODEL.md).

## Repository status

This repository is **private** and remains the canonical future implementation repository.

No public release or open-source license is currently granted.

See [LICENSE.md](LICENSE.md).

## Key documents

- [AGENTS.md](AGENTS.md)
- [STATUS.md](STATUS.md)
- [ROADMAP.md](ROADMAP.md)
- [CONTRIBUTING.md](CONTRIBUTING.md)
- [GOVERNANCE.md](GOVERNANCE.md)
- [SECURITY.md](SECURITY.md)
- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)
- [docs/REPOSITORY_MAP.md](docs/REPOSITORY_MAP.md)
- [docs/REQUIREMENT_TRACEABILITY.md](docs/REQUIREMENT_TRACEABILITY.md)
- [docs/AI_OPERATIONS.md](docs/AI_OPERATIONS.md)

## Recommended GitHub About description

The connected GitHub tool does not currently expose repository metadata editing. The recommended GitHub About description is:

> **Private local-first ChatGPT backup/archive manager with deterministic revision safety, verified exports, SQLite indexing, and AI/harness interoperability.**

The canonical metadata recommendation is also recorded in [.github/REPOSITORY_METADATA.md](.github/REPOSITORY_METADATA.md).

- T052: COMPLETE and validated through PR #99, CI `37213082579`, merged main `c650d7684f9031733a88ad643904fcda3cea7105`.


### Post-convergence hardening

After final T055 convergence, PRs #121, #123, #124, #125, and #126 ran a failure-first adversarial campaign across archive concurrency, persistence, UI asynchronous/error state, worker lifecycle, SQLite worker failure/order semantics, canonical JSON evidence preservation, and qualification-evidence freshness. Confirmed defects were reproduced in preserved red CI runs and repaired without weakening the frozen product baseline.

The final production hardening merge is `f2dcedc9e9062b3b378b6ce9510f5cf2ab939c74`. Exact-main CI `37252169155` passed 68 unit/contract files / 423 tests, Suite A 13/13, semantic visual 3/3, rendered Chromium 17/17, real Chromium + Violentmonkey Suite B, LibreOffice cross-reader, T054 support+release FRESH, T049 exact-source verification, scaffold/no-network, T055 convergence, and 4/4 independent T055 report tests. T054 now fingerprints all runtime TypeScript plus qualification/CI/build control files. The frozen state remains 57/57 tasks and 197/197 stable requirements. See `docs/POST_CONVERGENCE_HARDENING_AUDIT.md`.
