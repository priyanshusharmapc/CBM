# CBM release checkpoint

**Current toolchain pins (2026-12-21, P23).** Build and qualification use Node 26.15.1 LTS (`.nvmrc`, mirrored in `.node-version`) and npm 12.2.3 (`packageManager`). Run `node scripts/toolchain-preflight.mjs` before `npm ci`. Node is development and CI tooling, not a user runtime requirement. See `docs/adr/0048-node-26-npm-12-toolchain.md`. Every Node 24.22.0 / npm 11.19.0 value below is a historical receipt and is preserved as evidence. It is not a current instruction.

This repository is the development starting point for ChatGPT Backup Manager 3.1. The existing private release and previous worktrees remain separate. No publication, deletion or signed-in access follows from this checkpoint.

## First read

Run `python orchestration-schemas/profile.py --brief` from this repository. Use the selected routes for subsequent work. Confirm real accounts and remaining quota before dispatch. The current owner instruction supersedes every older assignment. Keep one owner for overlapping files and one desktop operator. Keep one worker through the related implementation and focused verification. Start fresh at each independent objective as defined in v3. The active profile overrides historical provider assignments in run logs.

## Existing Orca browser and native folder recovery

The owner reports that Orca's Default browser profile already has a signed-in ChatGPT account and Violentmonkey installed. Reuse that profile for authorized live checks. First observe the active profile, origin, sign-in, enabled userscript, version and live CBM build marker. An existing installation may be older than the checkout. Do not reinstall, change profiles, clear session data or initiate login by default. Existing access is not authorization to scan, export, change the installation or inspect personal chats. Use disposable synthetic fixtures for routine tests.

Keep one desktop operator. Use Orca browser controls for page actions and Windows UI Automation for the native folder chooser. The previous project verified WinApp CLI 0.8.0. Recheck the installed version and help before relying on old command forms. Prepare the exact approved disposable path before opening the chooser. Invoke Choose archive once, suspend browser input until the dialog closes, identify the dialog by owner and window handle, read back the exact folder field, then confirm once. Reinspect ambiguous results instead of reopening blindly.

After attachment verify the displayed path and independently check the archive UUID, expected index state and SQLite quick_check read-only. On reload the native handle may be lost. Reattach the same folder under a user gesture, verify identity and unchanged state, observe that nothing starts automatically, then use explicit Resume only within authorized scope. Confirm the same run ID, durable commits, expected file hashes and absence of duplicate or partial outputs. Monitor durable transaction records for interruption timing rather than depending on text inside the manager's shadow DOM.

## What was consolidated on December 15, 2026

The Phase 1 candidate 4fc5a452e8ff42f4badfb9eed9aaa87eee7620e6 is an ancestor of UI head 3de690b411d8408a88ac758bfb0b367e710e8104. The 72 intervening commits already include the UI work. The first checkpoint commit above that head preserves the four local changes to production-entrypoint.ts, operational-manager.ts, production-entrypoint.spec.ts and skip-and-output-reasons.test.ts. Work from main here. The product is at repository root. Use src/, tests/, scripts/ and docs/ directly. Old machine paths, historical scores and staffing references are historical only.

The requirements folder is a historical reference snapshot. The 207-requirement owner registry and source contract govern current work. Original runtime archives, personal exports, generated packages, test traces and signed-in receipts remain in their existing protected locations. Keep the 9d7b11e private baseline intact. Do not carry release approval to another build.

## Local checkpoint verification

The initial independent checkout passed Node 24.22.0 / npm 11.19.0 (historical pins, superseded 2026-12-21) installation, typecheck and build (3.1.0+src.cf33c14d0859) and 75 tests in eight suites covering comparison, project context, output refresh, the revision ledger and retention, index schema and contract, and UI skip/output explanations. This is focused evidence. The full browser gate remains open.

## First clean-checkout issue

[GitHub Actions run 49508015981](https://github.com/priyanshusharmapc/CBM/actions/runs/49508015981) failed at commit 40960bc. The suite-b-extraction test imported scripts/suite-b-qualification.mjs, which read dist/chatgpt-backup-manager.user.js before it existed. The ci script runs tests before build. A local build before focused tests masked this prerequisite. Reproduce from a clean disposable checkout and inspect the import-time read. Prefer separating the testable extraction helper from the executable qualification entrypoint if practical. Verify clean test startup and the full CI chain. Do not commit dist or weaken verification. This is routine engineering. The older browser failures still need separate triage.

The coordinator subsequently recorded local remediation in ea517ff. Check whether that commit is included in the tested remote head before interpreting a red CI badge. Do not repeat the extraction fix if already present. Preserve the current coordinator's run log and verify the next clean hosted run.

## Release sequence

1. Check git status, HEAD, source tree, Node and npm versions, and the stamped build. Use Node 24.22.0 and npm 11.19.0 for comparability (historical 2026-12-15 pins; since 2026-12-21 use the pins in the note at the top of this guide). Install from package-lock.json. Run typecheck, lint, build and focused tests against immutable inputs. Record exact results and any changed files.
2. Resolve the UI browser gate. The December 12 production-entrypoint run on 3de690b started clean and ended with four modified files. It reported 107 passes, five failures and an additional error. Reproduce with synthetic fixtures on the new checkpoint before drawing conclusions. Check local/manual modes, run and Pause state, 944 px long titles, disabled-action explanations and the Recovery lease. Investigate the extra error separately. Run the complete production-entrypoint suite on stable inputs, then refresh T046, affected output and accessibility checks, screenshots and independent UI review. Do not reuse old scores.
3. Preserve build-specific release evidence. Reconcile Phase 1 lineage and asset hashes. Check authorized T048 with the exact installed userscript and scoped profile, then T054, T049, current blocker observation, T055 and applicable owner acceptance. Reuse evidence only where the gate explicitly allows it. Check the final integrated source again. Never claim the UI checkpoint is qualified by the older candidate.
4. Preserve all five per-conversation outputs. Extract run, Resume, Current Thread, settings and archive control from the entrypoint incrementally. Complete agreed log retention, permission-aware reconnect with archive identity checks, performance measurements and Archive System documentation. Keep behavior under normal entrypoints covered. Finalize manifest, hashes, release notes, frozen-baseline proof, package and final gate summary. Obtain a distinct release decision.

## Conversation identity and retention

CBM already maintains a current accepted revision and a revision ledger. Keep the existing contract. Identity and comparison are in src/domain/identity.ts and src/ingest/candidate-comparison.ts. The index checks current revision consistency in src/index/archive-index.ts. Unchanged candidates skip, a local format refresh does not create a new revision, and degraded or conflicting evidence preserves the accepted record. Metadata changes and genuine revisions follow the existing comparison rules. Do not use a backup timestamp as identity.

The three-revision Raw retention window in src/archive/revision-retention.ts includes the current Raw. Older Raw pruning is conditional on durable commit, verification and semantic-work cue evidence. Ledger metadata remains. A window is not an unconditional disk limit. Keep test coverage for identical reruns, partial or divergent inputs, changed assets, interrupted commits, format refresh and retention eligibility. Do not introduce new cleanup operations, change the archive contract or build CIS integration in this release. CIS remains an independent permanent archive.
