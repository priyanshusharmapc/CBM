# ChatGPT Backup Manager

ChatGPT Backup Manager is a local archive tool for your own ChatGPT chats and
Projects. It saves Raw JSON, normalized data, Markdown, DOCX, attachments,
and a portable SQLite index in a folder you choose.

## Current status

The current release candidate is being qualified for Google Chrome desktop
with Violentmonkey. The candidate metadata is version 3.0.0 with build id
3.0.0+src.3c5705a33f45.

Automated qualification is being rerun on the current isolated candidate,
including the packaged Chromium + Violentmonkey lane and the task-local
LibreOffice cross-reader lane. The final owner-run exact-build checks are still
pending. This document does not claim that the current candidate has been
accepted for release.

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

Only use a folder that is not an accepted archive from an earlier test. Keep
the userscript file and its SHA-256 recorded with the archive or your own
release notes if you need to reproduce a run.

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
- Google Docs compatibility is not claimed by this release scope.
- Existing archives with older project-folder names are not renamed
  automatically.
- Redacted share copies are derived, heuristic, and incomplete; they never
  replace the canonical archive.
- The release candidate still requires the owner-only exact-build checks before
  release acceptance; Microsoft Word/Google Docs review and the throwaway
  Chrome live round are owner-controlled evidence.

## Maintainer documentation

The repository contains the archive contract, architecture notes, security
model, test strategy, release process, and append-only release evidence.
Those maintainer documents explain implementation details and qualification
history; this README is the end-user summary.
