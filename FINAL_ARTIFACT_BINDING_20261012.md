# Final artifact binding — 2026-10-12

This record binds the final validation evidence to the exact rebuilt userscript artifact. It is intentionally separate from the pre-existing audit history so that older hashes and stale checkpoint claims cannot be mistaken for the final state.

## Artifact

- Path: `dist/chatgpt-backup-manager.user.js`
- Bytes: `9,597,580`
- SHA-256: `834B4229DE13063ADDCE8F71204EF358C2C8A5B1DDCC1A446FDC147D0B4C49F0`
- Final rebuild: `npm run build` — passed
- Final typecheck: `npm run typecheck` — passed

## Validation bound to this artifact

- Focused Sol-review matrix: **39/39 passed** across archive workflows, production live source, retry policy, index rebuild, and production Recovery tests.
- Full unit/contract suite: **87 files / 669 tests passed**.
- System-Chrome production/accessibility/SPA browser suite: **19/19 passed**.
- T050 visual/output-fidelity suite: **9/9 passed**.
- Stop regression: passed; the cancelled operator-stop lineage now retains `attempt_count: 1`.

## Final audit disposition

- **AUD-007 — fixed in the reviewed scope.** Initial attempts complete before late retries; late retries honor zero-round budgets, retry eligibility, run-level round ordering, round delays, abort state, and progressive completion recovery. Production progress accounting now replaces a conversation’s prior deferred failure with its latest execution instead of double-counting it.
- **AUD-005 — still incomplete.** The non-empty missing/corrupt-index guard is present, but production still lacks the explicit filesystem-first Recovery attachment path that scans accepted files/records, constructs an `ArchiveIndexRebuildSnapshot`, and publishes a validated replacement index under writer coordination.
- Other audit qualification gaps remain separate from these implementation results, notably signed-in owner qualification and exhaustive canonical-requirement reconciliation.

## Evidence caveat

The browser tests use the repository’s system-Chrome harness and mocked provider/archive fixtures. They validate the built UI/runtime path but do not establish real signed-in provider qualification or replace the missing AUD-005 filesystem-first rebuild implementation.

## Remaining-audit execution update

The artifact bound by this update is the current post-AUD-005/AUD-015 build:

- Bytes: `9,617,302`
- SHA-256: `88AF8EDE37A2F44FAE72A0F355EAAE382A9DCD9252AE3748AC7E4662C7024DBE`

Additional evidence bound to this artifact:

- Focused runtime/Recovery/qualification tests: **48/48 passed**.
- Full unit/contract suite: **88 files / 673 tests passed** with a 30-second timeout to avoid false WASM startup failures under parallel isolation.
- System-Chrome browser qualification/output suite: **28/28 passed**.
- T054 support/release revalidation: **FRESH**.
- AUD-005 filesystem collector and coordinated rebuild path are now implemented and tested locally.
- AUD-015 first-open initialization is now serialized under a common archive lock, and UUID drift is rejected before ordinary mutation.

External qualification remains explicit: owner-signed-in evidence is still pending; T048 requires pinned Violentmonkey asset extraction; T049 requires LibreOffice for cross-reader release evidence; T055 cannot converge until those evidence files exist.

The owner qualification procedure and sanitized evidence contract are prepared in `AUDIT_016_OWNER_QUALIFICATION_RUNBOOK_20261012.md`.
