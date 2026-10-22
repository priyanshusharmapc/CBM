# AUD-016 owner qualification runbook — 2026-10-12

This document prepares the real signed-in qualification without fabricating owner evidence. The qualification must be performed by the account owner against the exact artifact below.

## Exact artifact to qualify

- Userscript: `dist/chatgpt-backup-manager.user.js`
- SHA-256: `88AF8EDE37A2F44FAE72A0F355EAAE382A9DCD9252AE3748AC7E4662C7024DBE`
- Bytes: `9,617,302`

## Required owner run

1. Install/load exactly the userscript artifact in the owner’s supported userscript manager/browser combination.
2. Open the owner’s signed-in `https://chatgpt.com/` session.
3. Attach or select a qualified local archive destination under the owner’s control.
4. Perform a real Current Thread run.
5. Perform a real Incremental Sync run.
6. Perform a real Full Export run.
7. Verify that canonical files and index rows are persisted locally.
8. Record sanitized evidence only: exact artifact hash, run mode, selected-count, completed-count, committed/unchanged/failed counts, HTTP status-class summary, archive verification result, and timestamps.
9. Do not include conversation bodies, credentials, cookies, tokens, personal identifiers, or raw account data in the evidence artifact.

## Evidence required to replace PENDING

`qualification/owner-live-qualification.json` must be replaced only with sanitized evidence that matches the exact artifact hash and records successful Current Thread, Incremental Sync, and Full Export runs. The following fields must no longer be null:

- `exactSource.gitRevision` or an equivalent exact source identity;
- `exactSource.userscriptSha256`;
- `runModes.currentThread`;
- `runModes.incrementalSync`;
- `runModes.fullExport`;
- `successState`;
- `canonicalCounts`;
- `archiveVerification`;
- `httpStatusClassSummary`.

The owner qualification file currently remains `PENDING_OWNER_QUALIFICATION`. A signed-in ChatGPT tab was observed locally, but no real account backup was started, no archive destination was selected, and no owner evidence was fabricated.

