# ADR-0048: Node 26.15.1 and npm 12.2.3 build and qualification toolchain

Status: Accepted (P23 toolchain modernization, 2026-12-21)

## Context

The P17 baseline pinned Node 24.22.0 and npm 11.19.0 across `.nvmrc`, `package.json`, the CI workflow, the G-OUT manifest, and literals in `scripts/reader-scale-qualification.mjs` and `scripts/test-harness.mjs`. The P22 full offline run stopped at `qualification:g-out` with `TOOLCHAIN_MISMATCH` because only npm 11.19.1 and 11.16.0 were available. The owner chose to modernize the toolchain instead of extracting npm 11.19.0.

Node and npm are development and CI tooling. The shipped product is a userscript and has no Node runtime requirement for users.

## Stable requirements

No stable requirement text changes, and no product, archive, format, identity, revision, retention, recovery, or security behavior changes. The work preserves the evidence paths for T001 (scaffold), T054 (dependency revalidation), G-OUT, G-READER-SCALE, and T055 (convergence).

## Decision

1. **Pins.** Node `26.15.1` (LTS) lives in `.nvmrc`; `.node-version` mirrors it. npm `12.2.3` lives in `package.json` `packageManager`. `engines` are `node >=26.15.1 <27` and `npm >=12.2.3 <13`. The G-OUT manifest keeps its own `toolchain` pins as an independent cross-check. Updates are reviewed pin changes with fresh evidence, never a floating `latest`.
2. **One shared check.** `scripts/toolchain-preflight.mjs` uses only Node built-ins. It reads the pins, checks that `.nvmrc`, `.node-version`, `packageManager`, `engines`, the `package-lock.json` root metadata, and the G-OUT manifest agree, and then compares them with the running Node and npm and with what `node`, `npm`, and `npx` resolve to on the child `PATH`. It prints expected and actual values and exits non-zero on any mismatch.
3. **Ordering.** `npm run ci` runs `node scripts/toolchain-preflight.mjs` first, then `npm run test:toolchain-preflight` (the preflight's own negative and positive tests, so the T054-fingerprinted test is exercised by the chain). The hosted workflow reads `.nvmrc` through `setup-node`, installs the `packageManager` npm on the ephemeral runner (`--print-npm-pin` also validates the pins first), and runs the preflight before `npm ci`. The 90-minute timeout, every gate, their order, failure propagation, and always-upload are unchanged.
4. **Gates.** `qualification:g-out`, `qualification:g-reader-scale`, and `test:harness` call the shared check instead of literals. They still run standalone and still write their failure receipts. The preflight runs before Git identity, input sampling, build, browser launch, or any test stage.
5. **Fingerprints.** `.nvmrc`, `.node-version`, and the preflight sources are T054 critical assets. `engines` and `packageManager` were already fingerprinted, so the first T054 comparison after this change reports the runtime change by design and requires fresh gates.
6. **Isolation.** Qualification stages the official Node archive and the registry npm tarball in a task-specific temporary directory, verifies the Node SHA-256 and the npm registry integrity, and uses a process-local `PATH`. Nothing is installed machine-wide.

## Alternatives

- Keep npm 11.19.0 by extracting it into a temporary directory: retired by the owner.
- Keep Node 24 and only move npm: npm 12 declares support for Node 22/24/26, but the owner chose the 26 LTS line.
- Floating `lts/*` or `latest`: rejected because qualification evidence must name exact tools.
- A `preinstall` hook for local setup: rejected because `--ignore-scripts` bypasses it and it hides a check inside installation. Local setup runs `node scripts/toolchain-preflight.mjs` before `npm ci`.

## Consequences

- Older release receipts, the P22 failed receipt, and fixtures that name Node 24 or npm 11 stay as history. Synthetic fixtures that use older values are labelled historical.
- Contributors need exactly the pinned pair for the gates. Product users need neither.
- Lock churn is limited to the root `engines` metadata. Resolved versions and integrity values are unchanged.

## Validation

`tests/release/toolchain-preflight.test.ts` covers the correct pair, wrong Node, patch-only npm mismatch, a missing or absent npm CLI, a mismatched child `PATH`, manifest and lock drift, and fail-fast before tests and input sampling. `tests/release/g-out-qualification.test.ts` proves the G-OUT receipt shows no inputs or commands on a toolchain mismatch.

## Supersedes / superseded by

Supersedes the Node 24.22.0 / npm 11.19.0 pin recorded in `STATUS.md` (T001 evidence and the 2026-12-17 G-OUT portability checkpoint). Those entries remain as history.
