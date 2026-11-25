# ChatGPT Backup Manager

ChatGPT Backup Manager is a local archive tool for your own ChatGPT chats and
Projects. It saves Raw JSON, normalized data, Markdown, DOCX, attachments,
and a portable SQLite index in a folder you choose.

## Current status

Version 3.0.0 is a release candidate. Its automated test chain passes,
including the Markdown and DOCX output checks and the LibreOffice
cross-reader check. Installation and live backup testing against a real
ChatGPT account are in progress, so this document does not claim a final
release.

Every build records its build id and SHA-256 in the release notes; keep the
userscript file and its SHA-256 with your archive if you need to reproduce a
run.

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

Only use a folder that is not an accepted archive from an earlier test.

## What is saved

The archive normally contains:

- Raw Conversation JSON as the highest-fidelity conversation evidence.
- Normalized JSON for deterministic processing.
- Standard and Full Fidelity Markdown.
- Standard and Full Fidelity DOCX.
- Conversation attachments and Project Sources when they are available to
  the signed-in page session.
- Project metadata and instructions when the page exposes them.
- A SQLite Archive Index and verification/integrity metadata.
- Sanitized operational logs and a run report.

The standard transcripts (`Conversation.md` and `Conversation.docx`) are
reading copies: the model, the title, the date and the number of messages,
then the conversation. Each message is labelled with who wrote it and its
number, for example "You · #3" or "ChatGPT · #4". Attachments show their
name, type and size with a link to the saved file. In the Word copy your
prompts sit in a green box and code is coloured. Ids, exact timestamps and
the Prompt Index are left out of the reading copy.

The Full Fidelity transcripts keep everything: message ids, exchange numbers,
exact provider timestamps, the Prompt Index, tool calls and results,
reasoning summaries and other technical content. Message numbers are the
same in both, so "#4" in the reading copy is "Message 4" in Full Fidelity.

Full Export, Incremental Sync, and Current Thread use the same local archive
engine. An official export or other recovery input can be supplied through
the import workflow when the signed-in page cannot provide a needed source.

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

- Results depend on what the signed-in ChatGPT page session exposes.
- DOCX output is checked automatically for Microsoft Word compatibility and
  with LibreOffice; review in Google Docs has not been performed yet.
- Equations are written as their LaTeX source in Cambria Math; they are not
  converted into editable Word equation objects.
- Existing archives with older project-folder names are not renamed
  automatically.
- Redacted share copies are derived, heuristic, and incomplete; they never
  replace the canonical archive.

## Maintainer documentation

For local development, `npm run test:harness` runs typecheck, lint, the
unit/contract/Suite A tests, separate single-worker stages for the loopback
filesystem tests and raw SQLite-WASM fixtures, a userscript build, and synthetic
Playwright workflow and output checks. Only the 10k-request stress case and
PowerShell `Expand-Archive` integration remain separate final-qualification checks. Node >=24.21 is required
and checked at startup. Its physical archive test gets a unique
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
