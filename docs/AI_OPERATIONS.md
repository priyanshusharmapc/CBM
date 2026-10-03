# AI Operations Guide

This guide supplements `AGENTS.md`.

## Objective

Make the repository usable by an AI agent that starts with no chat history.

## Bootstrap

An agent should be able to recover project state from:

- `README.md`;
- `AGENTS.md`;
- `STATUS.md`;
- `docs/DRIVE_GITHUB_AUTHORITY.md`;
- current issues/PRs;
- canonical Drive lifecycle documents.

## Safe operating loop

```text
Observe
-> identify authority
-> identify requirement
-> inspect live target
-> make bounded change
-> run evidence-producing validation
-> compare expected vs observed
-> keep/revert
-> persist decision/evidence
-> leave next action
```

## AI should not infer

Do not infer:

- that a planned dependency is installed;
- that a planned command exists;
- that a test passed;
- that a Checklist item passed;
- that live provider extraction is allowed;
- that a Drive product decision can be rewritten by repository docs.

## Handoff expectations

At the end of meaningful work, leave:

- current branch/commit;
- objective completed;
- tests actually run;
- unresolved blockers;
- requirement IDs;
- next recommended action;
- any Drive governance updates required.

## Remote GitHub adapter persistence

When operating through the remote GitHub connector without a real local checkout, the ODD machine-state root cannot be truthfully fingerprinted to a resolved local path. In that mode, persist continuity through `AGENTS.md`, `STATUS.md`, implementation ADRs, Git/PR/CI evidence, and the canonical Drive project. Do not fabricate `.development-observer/CURRENT_STATE.json` values. Initialize that machine state when a real local checkout is available.

## Temporary artifacts

Do not commit local screenshots, private archives or raw diagnostics unless they are intentionally sanitized and part of approved evidence.

## Human changes

Treat unexpected human edits as evidence to reconcile, not noise to overwrite.
