# ChatGPT Backup Manager

> **Development checkpoint** — Before planning or dispatch, run `python orchestration-schemas/profile.py --brief`. Read the [active selector](orchestration-schemas/active.json), its vN.json, [orchestration rules](orchestration-schemas/README.md) and [release guide](orchestration-schemas/RELEASE_GUIDE.md). This is a development checkpoint. Previous release approvals do not transfer.

> **Coordinator reminders** — Use the [Kiro permission loop](orchestration-schemas/README.md#kiro-permission-loop) immediately after dispatch and verify every response on the originating terminal. For authorized live tests, [Orca Default already has a signed-in ChatGPT account and Violentmonkey according to the owner](orchestration-schemas/RELEASE_GUIDE.md#existing-orca-browser-and-native-folder-recovery). Verify the live profile and build before acting. Keep routine tests synthetic.

ChatGPT Backup Manager is a local archive tool for your own ChatGPT chats and
Projects. It saves Raw JSON, normalized data, Markdown, DOCX, attachments,
and a portable SQLite index in a folder you choose.

## Current status

Version 3.1.0 Phase 2 implementation closure is on `main` at `037f56d`:
G1/G2/G3 settings and run-log UI polish, the decomposed production entrypoint,
bounded run-log retention, performance/bundle optimizations, permission-aware
archive reconnect, and the matching documentation reconciliation. Integrated
synthetic checks cover archive workflows, independent output verification,
local refresh and Offline Reader behavior. Final frozen-candidate
qualification, independent exact-build UI review, and owner-authorized
signed-in acceptance are still pending. See the
[3.1.0 release notes](CHANGELOG.md#310--qualification-pending) for the test
scope and [status](STATUS.md) for the remaining gates. No final PASS or release
readiness is claimed.

## Supported environment

- Google Chrome desktop.
- Violentmonkey 2.49.0.
- A local writable folder selected by you.
- A signed-in ChatGPT page session for your own account.

Firefox, Microsoft Edge, Safari, mobile browsers, Tampermonkey, and other
userscript managers are outside this release scope.

## Install

1. Install Violentmonkey in Google Chrome.
2. Open the supplied chatgpt-backup-manager.user.js file in the browser and
   confirm the userscript installation in Violentmonkey.
3. Open chatgpt.com and open ChatGPT Backup Manager from its launcher.
4. Attach a new, empty local archive folder when the manager asks for one.

On Windows, choose a folder with a short path, such as `Z:\CBMArchive`.
Backup Manager tests writes at its 220-character relative-path budget before
it initializes the archive. If the path check fails, choose a folder closer
to the drive root.

Use a disposable folder for qualification runs.

## What is saved

The five core files for each accepted conversation are listed below.

| File | What it contains |
| --- | --- |
| `Raw Conversation.json` | Accepted source evidence. Live conversation-detail responses retain their exact bytes. Imports that cannot isolate the original bytes use a labeled canonical object. |
| `Normalized Conversation.json` | A self-contained machine-readable record with the full message tree, active path and attachment inventory. |
| `Conversation.md` | The active-path reading copy with turn numbers, attachment links, inline images, LaTeX and numbered citations. |
| `Conversation.docx` | The active-path reading copy with a title band, numbered turns, prompt bubbles, native OMML equations where conversion succeeds, and superscript citations with Sources lists. |
| `Conversation - Full Fidelity.md` | A readable audit record with message and turn numbers, a Prompt Index, available source metadata and activity, and an alternate-branch appendix where applicable. |

The reading copies keep visible conversation content and leave detailed source
and activity records in the archive. Supported web citations appear by the
cited text with a Sources list for each reply. DOCX falls back to the original
LaTeX for formulas it cannot convert, with a verification warning.

Stored attachments keep their original names where available, with filesystem
sanitization and numbered suffixes for collisions. The archive also holds
available Project Sources, Project metadata and instructions, a SQLite Archive
Index, integrity and verification records, and sanitized logs and run reports.

### Offline Reader and refresh

Open `Derived/Offline Reader/index.html` from disk. The read-only Reader uses
local files and needs no server or network. It lists and searches conversations,
loads each transcript on demand, renders math locally, and offers a Full
Fidelity view with alternate branches. Automatic generation is on by default
after runs that change the archive, and reuses unchanged conversation files.
You can turn it off in Settings or use **Regenerate Offline Reader** in the
Archive tab. Turning it off leaves an existing Reader in place.

Output Format Version 2 is recorded in the index and `_record.json`. Older or
unversioned output sets refresh from accepted Raw when processed or through
**Refresh outputs** in the Archive tab while the archive is idle and no run is
waiting for Resume. Refresh needs no provider request and creates no new
conversation revision. It removes the retired `Conversation - Full Fidelity.docx`
when its conversation is regenerated. Opening an eligible older archive
updates generated Archive System documentation to Archive Contract 1.2.0.
The Normalized schema is 2.0.0 and the Archive Index schema is 3.

Full Export, Incremental Sync, and Current Thread use the same local archive
engine. An official export or other recovery input can be supplied through
the import workflow when the signed-in page cannot provide a needed source.

### Archive reconnect and run-log retention

- After a successful folder attach, the browser keeps a non-authoritative
  handle and archive UUID. After reload, **Reconnect archive** appears when
  that record is usable. Startup only reads the record and queries permission;
  it does not request access, open the archive, write archive files, or start a
  run. A Reconnect click requests permission if needed and verifies the
  existing Archive Index UUID before attaching. Empty, unreadable, or different
  folders fail closed. **Forget this folder** clears only the browser record.
- **Run log retention** defaults to **Keep all run logs**. Optional bounds keep
  the newest 100, 30, or 7 finished runs while preserving the seven-run floor
  and active, resumable, failed, problem-bearing, and non-HEALTHY logs. Bounded
  cleanup runs only after durable finalization; Archive Index run rows remain.

## Privacy and safety

The manager reads your own ChatGPT data through your signed-in chatgpt.com
page session and writes the resulting archive to the folder you select.
Routine requests are sent only to chatgpt.com. The product does not send your
archive to a separate backup service.

Diagnostic bundles are sanitized and are designed to contain counts, hashes,
versions, statuses, and other troubleshooting metadata rather than full
conversation bodies. Raw Conversation JSON is the high-fidelity archive
record, so protect the archive folder like any other personal data.

The page-world diagnostics bridge is disabled by default. A local test harness
may explicitly opt in with `?cbm-debug=diagnostics`; this setting is not needed
for ordinary use and should be removed from a normal ChatGPT URL.

The manager does not bypass authentication, CAPTCHA, rate limits, anti-abuse
controls, or other protective measures. It does not resume remote work
automatically after a reload; an interrupted run requires an explicit Resume
action.

## Known limits

- After reloading ChatGPT, use **Reconnect archive** when it is offered, or
  choose the folder again with the native picker. Reconnect availability
  depends on browser handle persistence and permission; the remembered handle
  is convenience state, not archive authority.
- The available signed-in evidence did not prove a change involving attachments
  with the same provider basename. No separate Project Attachments surface was
  observed in that qualification. Backup coverage depends on what the signed-in
  session exposes.
- Google Docs was not tested. LibreOffice is the sole reader approved for final
  G-VQA. The waiver applies to the Word reader check only. Spec 05 content
  checks and exact-candidate identity still apply.
- Existing archives retain their allocated folder and attachment names.
- Redacted share copies are derived, heuristic, and incomplete.

## Maintainer documentation

### Development toolchain

Node and npm are development and CI tooling only. Users install the userscript
and need no Node runtime. Maintainers use exactly Node `26.15.1` (LTS, pinned in
`.nvmrc` and mirrored in `.node-version`) and npm `12.2.3` (`packageManager` in
`package.json`). `engines` allow `node >=26.15.1 <27` and `npm >=12.2.3 <13`.
Check the pair, including what `node`, `npm`, and `npx` resolve to on `PATH`,
before installing dependencies:

```
node scripts/toolchain-preflight.mjs
npm ci
```

The check has no dependencies, prints expected and actual versions, and exits
non-zero on a mismatch. `npm run ci` runs it first, and the hosted workflow runs
it before `npm ci`. See [ADR-0048](docs/adr/0048-node-26-npm-12-toolchain.md).
Earlier release receipts that name Node 24 or npm 11 are history.

### Development harness

For local development, `npm run test:harness` runs typecheck, lint, the
unit/contract/Suite A tests, separate single-worker stages for the loopback
filesystem tests and raw SQLite-WASM fixtures, a userscript build, and synthetic
Playwright workflow and output checks. The 10k-request stress case and PowerShell `Expand-Archive` integration run
separately. The exact toolchain pins above are checked at startup. Its physical archive test gets a unique
`scratch/runs/harness-<id>` root, which the harness removes only after the
Playwright process and its cache handles have exited; failed run data is retained.
The browser harness connects to the workspace-local
archive bridge through `?cbm-archive=qa`; it writes under
`runtime/qa-archive/scratch` and does not open a native folder picker. To inspect
the bridge independently, `npm run dev:archive` binds only to 127.0.0.1 and
serves the fixed `runtime/qa-archive` root. On Windows the harness reuses the
installed system Chrome with a disposable Playwright profile, avoiding a
separate Chromium download.

On real ChatGPT pages, the QA bridge uses an anonymous userscript-manager request
restricted to the fixed loopback endpoint (`GM_xmlhttpRequest`, `@connect 127.0.0.1`).
Provider acquisition remains same-origin page fetch; the bridge does not relax CSP
or forward account cookies. The synthetic physical-output test enforces a
`connect-src 'self'` policy to cover this real-site boundary.
It also runs the built userscript with a wrapped `self` to catch userscript-world
ZIP scheduling failures that ordinary page injection would miss.

The repository contains the archive contract, architecture notes, security
model, test strategy, release process, and append-only release evidence.
Those maintainer documents explain implementation details and qualification
history; this README is the end-user summary.
