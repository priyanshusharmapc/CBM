# Suite A Qualification

Suite A is the deterministic, synthetic/local qualification lane for ChatGPT Backup Manager.

## Authority and isolation

Suite A never uses the user's personal ChatGPT account and never enables live automated/programmatic ChatGPT acquisition. It directly injects the built candidate into synthetic ChatGPT-compatible browser surfaces and exercises local archive/runtime logic with generated inputs and deliberate failures.

The frozen qualification contract is:

- Chromium direct-injection browser surface;
- synthetic ChatGPT SPA;
- synthetic ChatGPT API/fault catalogue;
- deterministic fault-injected ArchiveFileSystem;
- seeded model/property/fuzz testing;
- controlled mutation-killer cases;
- crash/recovery tests against the production transaction state machine;
- permanent historical MASTER regressions;
- repeated deterministic cycles;
- escalating 100, 1,000, 5,000, and 10,000 conversation tiers.

## Determinism

Property/fuzz seeds and scale seeds are fixed in source. A failing generated case must be reproducible from the recorded seed/case. The scale generator emits a deterministic corpus fingerprint.

## Synthetic API

The API harness represents General, Starred, Archived, Projects, Project conversations, conversation detail, Project Source, and attachment resources. Its fault catalogue includes:

- 401, 403, 404, 408, 425;
- 429 with and without Retry-After;
- 500, 502, 503, 504;
- connection failure;
- slow headers;
- slow/stalled body;
- malformed/truncated JSON;
- wrong conversation identity;
- repeated cursor;
- inconsistent total.

The harness itself performs no hidden retry.

## SPA and virtualization

The browser surface models a semantic ChatGPT sidebar/profile anchor, route transitions without page reload, compact/expanded sidebar geometry, React-like subtree replacement, profile-anchor deletion/recreation, virtualized history, and virtualized long conversations. The production userscript is injected from `dist/chatgpt-backup-manager.user.js`.

## Filesystem and crashes

`FaultInjectedArchiveFileSystem` wraps the real archive interface and can fail the Nth call of each filesystem operation. Crash tests use the production T006 transaction implementation and prove prior accepted state remains authoritative or deterministically recoverable.

## Historical MASTER defects

`master-regressions.ts` is a permanent registry of the 17 historical defect classes. Each entry points to a behavioral test marker. Suite A fails if an anchor disappears, so historical regression coverage cannot silently erode.

## Scale claims

The scale report is written to:

`test-results/suite-a/t047-scale-report.json`

A tier is qualified only when deterministic corpus correctness plus the configured memory/time gate passes. The report identifies the largest passing tier. Browser SPA responsiveness is separately qualified by the T047 Playwright suite.

## CI commands

- `npm run test:suite-a`
- `npm run test:browser:t047`
- `npm run test:browser:qualification`

The normal `npm run ci` includes Suite A and browser qualification. CI retains `test-results/` and `playwright-report/` as evidence.
