# ADR-0043: Current Thread runs carry a durable reviewed target

Status: Proposed (2026-11-28, pending owner acceptance and requalification)

## Context

The 2026-11-28 Opus integration review of the frozen 3.0.0 candidate
(`3.0.0+src.258027999155`, userscript SHA-256 `d53f076c…c388`) found three
Current Thread defects. The coordinator reproduced F1 independently on the
exact package bytes.

- **F1.** A fresh Current Thread run saved the Select-tab selection as its
  provisional scope and re-read the conversation from the page route. The real
  target reached the run record only after the provider detail fetch. If the
  page reloaded during that fetch, Resume either backed up an unrelated
  selected conversation and reported clean-complete, or failed on every
  attempt. In the failing case the run stayed open, so all ordinary modes
  stayed disabled for that archive. The resumable-run projection
  (`stableItems` in `manual-resume.ts`) lists the provisional
  `selectedConversationIds` as pending items. A stale selection therefore
  followed the ordinary unfinished-item Resume path.
- **F2.** `currentChatConversationId` accepted only `/c/<id>`, so Current
  Thread was unavailable on Project and custom-GPT chats
  (`/g/<gizmo-segment>/c/<id>`).
- **F3.** Current Thread replaced the Select-tab inventory and selection with
  its one-conversation inventory. This silently narrowed the next Full Export
  or Incremental Sync.

## Stable requirements

- REQ-PROD-003 (Current Thread through the canonical engine)
- REQ-PROD-005, REQ-API-010 (manual Resume continues the interrupted run)
- REQ-COMP-001, REQ-COMP-008 (correct terminal class; reports preserve run scope)
- REQ-UI-005 (individual selection remains the user's choice)
- Spec 02 §28 (Current Thread shows title, conversation ID and Project context)
- Spec 02 §29 (Recovery and Manual Resume leave a way forward)

No product scope changes. These decisions implement existing requirements.

## Decision

1. The Current Thread review captures the open conversation once
   (`reviewedCurrentThreadId`). A fresh run's scope is exactly that ID, never
   the Select-tab selection. The provisional run scope stores it as
   `selectedConversationIds: [id]` and as `currentThreadConversationId: id`
   before any provider request. The resolved-scope update keeps that key.
   Source resolution and the engine use this ID and do not read the page route
   again.
2. A Current Thread run is resumed from its durable `currentThreadConversationId`
   when it was interrupted with `scopeResolution: "pending-provider-inventory"`.
   A legacy run without that key throws `CURRENT_THREAD_TARGET_UNRECOVERABLE`
   before any provider request. Its target cannot be known: the 3.0.0 candidate
   saved the unrelated Select-tab selection there. The failure path then
   closes the run as `FAILED` instead of preserving it as resumable. It
   records a non-retry-eligible problem with retry state `start-new-run`.
   Such a run had zero committed items, so no archive data is lost. Ordinary
   modes become available again.
3. `currentChatRoute` accepts an optional `/g/<segment>` prefix. It classifies
   the chat as `general`, `project` (segment starts with `g-p-`) or
   `custom-gpt`. The conversation ID is the same provider ID in all three
   shapes. The review shows a `Project context` line, using scanned Project
   names when the inventory has them.
4. Current Thread source resolution keeps its inventory local to the run. It
   reconciles the one-conversation selection without calling
   `applyResolvedInventory`, and the controller's scanned `inventory` is not
   replaced. The review states that the Select-tab selection is unchanged.

## Consequences

- Runs created by this build resume Current Thread correctly after a reload.
- Interrupted Current Thread runs from the 3.0.0 candidate that never resolved
  their scope are closed as FAILED on Resume rather than continued. The user
  reopens the chat and runs Current Thread again.
- The `/g/…/c/<id>` route shape for Project chats comes from general knowledge
  of ChatGPT routing. It has not yet been observed in this workspace's
  signed-in receipts. Confirm it in the designated QA profile.
- Any change to the userscript bytes invalidates the frozen candidate's
  qualification. A new candidate must pass the release gates again.

## Validation

- Unit tests: `tests/unit/round8/production-source.r8.test.ts` covers route
  parsing and context, and `tests/unit/manual-resume.test.ts` covers durable
  target and legacy refusal.
- Browser tests (synthetic, in `tests/browser/production-entrypoint.spec.ts`):
  - Current Thread interrupted before scope resolution resumes the reviewed
    conversation, with and without an unrelated preselection.
  - A legacy-shaped run is closed as FAILED with no provider request, and the
    ordinary modes are enabled again.
  - Current Thread works on Project and custom-GPT routes.
  - The Select-tab selection carries unchanged into the next Full Export.

## Supersedes / superseded by

None.
