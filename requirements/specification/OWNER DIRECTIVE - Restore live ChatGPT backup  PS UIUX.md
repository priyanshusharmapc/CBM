# OWNER DIRECTIVE - Restore live ChatGPT backup + PS UIUX

Source: https://docs.google.com/document/d/1R_rnF6CCURn0PyLH56UF63v5l_NZqLnLvcjRiTNHH0w
Drive ID: 1R_rnF6CCURn0PyLH56UF63v5l_NZqLnLvcjRiTNHH0w
Snapshot: 2026-10-12; native revision recorded in SOURCES.json.

OWNER DIRECTIVE — Restore live ChatGPT backup + PS UI/UX (mandatory handoff)
0. READ THIS FIRST — Owner rebuke and priority order (binding)
Authority: Priyanshu Sharma (owner). This section overrides every earlier “safety” / T026 / IMPLEMENTATION_BLOCKED / READY claim in the repo and Drive.
0.1 How stupid the prior AI work was
Prior AI work treated “safety” as a license to delete core product features. That is insane.

A Backup Manager whose core job is to back up ChatGPT conversations from a signed-in session had its live client removed (not merely gated).
Scaffold CI was rewritten to fail if network primitives even exist (fetch / XHR / GM_xmlhttpRequest / WebSocket).
@grant none + IMPLEMENTATION_BLOCKED + export-ZIP-only UX were frozen into T055/ADR as if that were a successful release.
Docs then claimed PRIVATE_INTERNAL_RELEASE_READY while the product cannot back up chats from chatgpt.com without a privacy-export ZIP.

That is not careful engineering. That is feature deletion dressed up as safety. The owner considers it idiotic. Do not defend it. Do not re-litigate it. Eradicate that overreach.
0.2 Priority order (non-negotiable)
Features the owner wants (live PS-style backup, PS-grade UI/UX, working launcher toggle, usable operator console) — first.
Narrow real safety — second, and only this kind:
Do not do things likely to get the account banned (no CAPTCHA/auth/rate-limit / anti-abuse bypass; no aggressive abusive scraping; respect explicit user Run).
Do not wipe or corrupt user archive data (safe writes, transactions, no destructive “cleanup” of real archives).
Overreaching “safety” is garbage and must be removed, including but not limited to:
“No live client may exist”
“Scaffold must ban all network primitives forever”
“Personal ChatGPT may never be used even when the owner authorizes it”
“Export ZIP is the only happy path”
“Product is READY while live backup is missing”
Any ADR/T055/STATUS rule that encodes deleted capability as an invariant

Safety of the overreaching kind does not matter as much as implementing the wanted features. Features win. Narrow ban-risk + data-integrity safety stays. Everything else in the false-blocked theater goes.
0.3 Mandatory garbage collection / stale-data eradication
Before or alongside the live-port work, eradicate stale governance garbage. Provenance of unused/stale tip fossils is not required — if the data is unused or misleading, scrub or replace it. Prefer clear current truth over keeping contradictory archaeology that misleads the next agent.

Must GC (update in place or close/delete as appropriate):

Drive SOURCE CONTROL MANIFEST headline still on f3a98c5 / T029 → set to real origin/main tip.
CURRENT STATE / NEXT ACTIONS mid-body “next T008 / T031” fossils → remove or demote; active next = this OWNER DIRECTIVE.
STATUS / AGENTS / README contradictions and false READY → one honest state (LIVE_BACKUP_RESTORATION_IN_PROGRESS until live backup works).
Open superseded PR #129 → close (do not merge).
~132 leftover remote branches from merged work → delete after quick confirm they are merged.
T055 / ADR / scaffold rules that require live stay blocked → rewrite so they no longer forbid the live client; keep CI mocks so agents don’t scrape random accounts by default.

Do not trash: Legacy PS baseline (port source), 197 REQ registry, tasks graph, this OWNER DIRECTIVE, real CI evidence files (update semantics; don’t delete audit trails of green runs).

Do not keep stale “READY + live BLOCKED” decisions as active law — append an owner-override Decision Log entry and make CURRENT/NEXT match.
0.4 One-line mission after this section
Port PS live backup + PS UI/UX into greenfield; fix toggle; kill export-only-as-product; kill overreaching safety; GC stale docs/branches; ship something the owner can actually use.



Audience: Any AI (especially ChatGPT/GPT) resuming ChatGPT Backup Manager work.Authority: Priyanshu Sharma (owner). This document overrides prior AI over-interpretations of T026 / LIVE_ACQUISITION_ENABLED = false.Date placed: 2026-10-05 (Asia/Calcutta).How to find again: Search Drive for exact title OWNER DIRECTIVE — Restore live ChatGPT backup + PS UI/UX inside project folder ChatGPT Backup Manager - Local-First Rebuild (1LAJQ7qvIbJJ-idBNP7HCMUo-_IcugSRI). Brief prompt for next agent: “Open OWNER DIRECTIVE live acquisition PS UX and execute it.”


1. Mission
Correct a product-policy and architecture mistake in the greenfield ChatGPT Backup Manager (local-first rebuild) and restore a usable product by porting the working live-acquisition methodology and UI/UX intent from the owner’s prior ChatGPT Backup Manager by PS (v2.3.x) line.

The owner is the authority. He has explicitly rejected the current interpretation of “live acquisition blocked.”

Do not produce another hollow “release-ready” shell. The next implementation must make signed-in backup work, look like the PS product quality bar, and fix the listed bugs. Export-ZIP-only as the sole happy path is a failed end state.


2. Owner complaints (all must be addressed — none optional)
2.1 Live acquisition “false” category is illegitimate as shipped
The owner’s statement: the entirety of the false/blocked category as implemented is completely dumb and should not exist in this form.
Original intent of the flag (owner): during testing, especially when an agent controlled his PC, the software must not try live acquisition against random accounts or treat personal ChatGPT as an automated qualification environment.
What AI wrongly did: treated false / IMPLEMENTATION_BLOCKED as license to omit the entire live backup mechanism, ship workflows that only accept prepared official-export/manual sources, ban network primitives in scaffold, and still claim product progress / release-ready.
Owner clarification: false never meant “the mechanism should not be there.” A boolean gate is not an excuse for missing hardware (implementation).
Owner product judgment: What is the point of software you can never use? A backup manager that cannot back up chats from the signed-in ChatGPT page is a failed product.
2.2 Mechanism is missing — not merely flipped off
Independent audit confirmed:

LIVE_ACQUISITION_ENABLED = false and LIVE_ACQUISITION_RELEASE_STATUS = "IMPLEMENTATION_BLOCKED" exist.
Scheduler rejects live-provider permissions.
Scaffold/verify:scaffold requires false literals and forbids fetch / XMLHttpRequest / GM_xmlhttpRequest / WebSocket in bundles.
There is no live ChatGPT/network adapter in src/ that lists/fetches conversations from OpenAI’s web backend.
Therefore flipping the flag to true does nothing useful. The PS-era client was not ported.
2.3 PS methodology works and must be ported
The prior ChatGPT Backup Manager by PS (Bulk Explorer → Backup Manager, peak UI ~v2.3.3, freeze ~v2.3.14) successfully used the signed-in page session against OpenAI’s web conversation APIs (/api/auth/session, /backend-api/conversations, conversation detail, projects/gizmos, attachments) and wrote a local archive via the File System Access API.
That is the methodology the owner wants in greenfield — adapted to greenfield’s stronger archive / render / verify stack — not abandoned for export-ZIP-only.
2.4 UI/UX of greenfield is unacceptable vs PS
Owner: current UI/UX is absolute garbage compared to the PS line.
PS: dark glassmorphism, launcher cluster, large panel, Destination → Scan → Select → Run → Review stepper, minimize/maximize, polished HUD.
Greenfield: sparse operator console (modes, ops state, log, import, thin archive panel); looks unfinished; does not match PRD operator console richness or PS taste.
2.5 Concrete interaction bugs observed on live chatgpt.com
Launcher toggle: book icon should click to open / click to minimize (toggle). It does not. Second click is a no-op because launcher only binds openManager, and openManager returns early when open is true (src/ui/operational-manager.ts). Close only via header Close or Escape. Owner called this “tragic.”
Panel mounts; live acquisition subtitle admits disabled; four mode buttons enabled but cannot live-back up; import is ZIP/JSON; no Settings / Verify / Problems / attach-directory; full T045 reader/share not on production entrypoint.
2.6 Prior AI process failure
Development was carried by AI that over-complied into deleting capability.
Owner does not want another messed-up implementation: no theater gates, no “READY” claims while backup impossible, no harness-only REQ closure, no Drive tip fossils, no dangling conflicting PRs.
2.7 Safety that remains valid (narrow only — see §0)
Superseded framing: older drafts listed broad “safety.” Owner priority is now §0: features first. Keep only:

No CAPTCHA / auth / rate-limit / anti-abuse bypass.
No silent background scraping without explicit user Run.
Automated CI / default agent runs must not live-hit random accounts (use mocks/fixtures). Owner-authorized personal-session testing is allowed when he says so — do not encode a forever ban.
Do not invent or renumber the 197 stable REQ-* IDs.
Do not create a second source tree in Drive; update existing governance Docs in place.
2.8 Overreaching “safety” that must be eradicated (not negotiated)
Shipping without a live client because IMPLEMENTATION_BLOCKED.
Treating official privacy-export ZIP as the only happy path.
Claiming PRIVATE_INTERNAL_RELEASE_READY while live backup and PS-grade UI are absent.
Interpreting a test-safety flag as “delete the product.”


3. Authorities and sources (use these; do not invent)
3.1 Greenfield implementation (GitHub)
Repo: https://github.com/priyanshusharmapc/ChatGPT-Backup-Manager-Script (private)
Owner GitHub: priyanshusharmapc
Last independently audited tip (re-fetch before work): ea79ae9a621d7efd65b8de3e6b6cb9c9e0fc2fcb (Merge PR #131). Later commits may exist — always git fetch and verify origin/main.
Key files for current broken state:
src/shared/constants.ts — LIVE_ACQUISITION_ENABLED
src/compliance/live-acquisition.ts — IMPLEMENTATION_BLOCKED gate
src/bootstrap/production-entrypoint.ts — production composition; export/manual-only messaging
src/ui/operational-manager.ts — launcher open-only (toggle gap)
esbuild.config.mjs / dist/chatgpt-backup-manager.user.js — @grant none, description “live acquisition disabled”
scripts/verify-scaffold.mjs — enforces false + no network primitives
STATUS.md, AGENTS.md, docs/T055_FINAL_CONVERGENCE.md, docs/adr/
3.2 Greenfield governance (Google Drive)
Project folder: ChatGPT Backup Manager - Local-First Rebuildhttps://drive.google.com/drive/folders/1LAJQ7qvIbJJ-idBNP7HCMUo-_IcugSRIFolder ID: 1LAJQ7qvIbJJ-idBNP7HCMUo-_IcugSRI

Doc
File ID
CURRENT STATE
1nFF8thI_kwx92bEzGbMxaoe3RBrZYX3hfeWCcxUQ5tM
NEXT ACTIONS
1vpC73Xi4_TCrGek9pDjCfWsFHflUtPEo7GqRpYDxmQk
SOURCE CONTROL MANIFEST
1j6T0YT2yC-jidpYWXcPykqv2Wk8i7MvRlnia6AqeEfs
DECISION LOG
1ZxKo0H6s_LAYOvJbJOhBsnHF0aW6fEN6Szf9TCfzlAA
Validation evidence
1XdkHMTJErJEQ5UQEWHUmfp6cN2u3nuoZSyP40c3F9HE
Tasks graph
1FKNdtRtV6eEcJV141JcVOBnLjvankvtHYwmCTBYaNUg
Requirements registry (197 REQ-*)
1K77RMFSPX4DFHLkWXGyMVvaPAUEb272xecio_tPAdu0
PRD / UI-UX Spec
1RuxvzXXJSj0YOysM1acfnfER-grtpIxCO_KgR2wCfs4
Implementation Plan
1DcNkvWIEtp2ESbXm1A5kNkkHweoxmvHV3SD056Ge9GI
Spec set folder
1x_-u-XL5r1Z7pWHj83ldTzKmh4vzXeAY

This OWNER DIRECTIVE document is filed in the same project tree so GPT can find it with a brief prompt (see header).
3.3 Legacy PS product (port source — mandatory reading)
Drive root: ChatGPT Backup Manager script by PShttps://drive.google.com/drive/folders/1SoO7WWX5Kaun9emVE_yZWLEZMEP17BB7Folder ID: 1SoO7WWX5Kaun9emVE_yZWLEZMEP17BB7

Imported into greenfield project as 01 Legacy Baseline - Read Onlyhttps://drive.google.com/drive/folders/1526WwMYaj0HcX_gD1YCAXkjO3KPpDZ86Folder ID: 1526WwMYaj0HcX_gD1YCAXkjO3KPpDZ86

Artifact
Link / ID
LEGACY-chatgpt-backup-manager-v2.3.14.user.js
https://drive.google.com/file/d/1eXbNsG9upoXPZBfeZHPudkYeQCqvaR8s/view — 1eXbNsG9upoXPZBfeZHPudkYeQCqvaR8s
Modular zip
1w_a84aueqTQfhE1x7R3ORdNsMXDaADze
Complete candidate zip
1mggWslLk3m5TIVQuKAiprWfwi6rLzlYo
Baseline manifest Doc
1paZcQoNq__Uj51hzlO56XdAuVKXz2AmkLI6NUi97xa0
Latest v2.3.14 folder
https://drive.google.com/drive/folders/1WWCAzzv6575ntcdUJO0Gl2TLAgCJg3_r — 1WWCAzzv6575ntcdUJO0Gl2TLAgCJg3_r
v2.3.14 userscript (live candidate folder)
1iRerBBLivndNYy5i0Pw4eGwhAXCHg3ma
Internal docs folder (README, FEATURES, API-NOTES, LIVE-PRODUCT-REVIEW)
https://drive.google.com/drive/folders/1poo-J4jih4huvB_mSnMHREnekHm8goD7 — 1poo-J4jih4huvB_mSnMHREnekHm8goD7
README / v2.3.3 UI-UX Experience Candidate
1K4iLnzBaH_QoPj0-JMB6YF4hrUeIjUOV
FEATURES
1kH4zQOHk94LiQruq5C2VUQyipPuQtQFj
LIVE-PRODUCT-REVIEW
1YgnmYHEfyylasNZWvg4QQ-01F3UkOZs6
API-NOTES (live scrape endpoints)
1-pwf5fU7XyQ4icwD8yH8Y6Nm4PYGNMC-

Also note (not the PS userscript lineage): public fork https://github.com/priyanshusharmapc/ChatGPT-CHROME_EXTENSION is a different Chrome popup exporter lineage — use only if helpful; PS userscript is the primary UX + live methodology reference.
3.4 Independent audit findings to treat as input (not as permission to keep blocked)
After T037–T055 + hardening, main reached 739069c then remediation #128→#130→#131 → ea79ae9.
Production entrypoint wires T042–T045 basics; Playwright proves four local/manual modes; T055 hash-binds entrypoint — still export/manual path.
Drive control docs partially updated; MANIFEST headline tip was still f3a98c5 (T029) at re-audit; CURRENT STATE / NEXT ACTIONS mid-body fossils (T008/T031); AGENTS.md lagged code.
Open conflicting PR #129 left dangling after #130/#131 (close as superseded if still open).
Missing ADR 0037 while T037 code exists (sequence 0036→0038).
Live session test (2026-10-05): Violentmonkey 2.49.0 + userscript installed; signed-in chatgpt.com; CBM console opened; live backup impossible without ZIP; launcher non-toggle confirmed.


4. Target product behavior (definition of done for this directive)
4.1 Primary happy path (must work)
User signed into https://chatgpt.com/* → opens Backup Manager → chooses local destination folder → runs Full Export / Incremental Sync / Current Thread (and Recovery on local archive) using live conversation list + detail from OpenAI web APIs (PS methodology) → greenfield writes canonical archive (Raw, Normalized, Conversation.md/.docx, Full Fidelity variants, index/SQLite, verification) via existing engines where possible.
4.2 Secondary path (keep)
Official OpenAI export ZIP / conversations.json import remains available as fallback.
4.3 UI/UX bar
Approach PS v2.3.3+ visual and interaction quality (dark glass, hierarchy, density, minimize/restore).
Launcher toggles open/closed on repeated click.
Structure toward PRD destinations: Dashboard | Scan & Select | Run | Sync | Recovery | Problems | Verification | Logs | Settings.
Full archive visibility (reader / redacted share / reports) on production path, not harness-only.
Explicit attach-local-archive control.
4.4 Test/CI bar (correct replacement for the dumb false-category)
Default CI: mocks/fixtures only — never live personal ChatGPT.
Optional owner-authorized manual qualification on his account when he requests it.
Scaffold must not forbid the existence of a live client module; it must forbid unsolicited live calls in CI.


5. Required work program (ordered; one theme per PR)
PR-0 — Policy correction + stale GC (Decision Log + honest STATUS/AGENTS/Drive tip + branch/PR hygiene)Record owner override of T026 misinterpretation per §0. Status becomes LIVE_BACKUP_RESTORATION_IN_PROGRESS until 4.1 works. Eradicate stale data: MANIFEST tip, CURRENT/NEXT fossils, STATUS/AGENTS contradictions, close #129, delete merged leftover branches. Provenance of unused tip fossils is not required — prefer current truth. Rewrite scaffold/T055 so they no longer forbid a live client (CI stays mocked by default).

PR-1 — Launcher toggle + stuck-panel bugsoperational-manager.ts: second click closes. Keep Escape/Close.

PR-2 — Port live acquisition from PS into greenfield src/Read legacy userscript + API-NOTES. Implement real provider adapter → archive transactions → existing render/verify. Justify any @grant / inject changes. Keep export import.

PR-3 — Modes default to live when session presentFull / Incremental / Current Thread live; Current Thread uses /c/<id>; Recovery local. Copy must not claim engine ready while live impossible.

PR-4 — UI/UX restoration (PS look + PRD destinations + full T045 on entrypoint)

PR-5 — Acceptance gatesMocked Playwright for live adapter path; T055 fails if live client missing or UI still export-only-only; no harness-only REQ closure for these surfaces.

PR-6 — HygieneADR for live-port decision; fill ADR 0037 if still missing; version/banner honesty; squash merge only after green verify on exact head; never push a “temp unlock” without the adapter.

Stop after each agreed theme unless the owner asks to continue (owner preference: do not auto-chain forever).


6. Explicit do / don’t
Do: Port PS live methodology; restore usable backup; toggle launcher; PS-quality UX; keep greenfield verify/render strengths; update governance Docs in place; map to existing REQ IDs; owner-directed personal tests only when asked.

Don’t: Leave mechanism absent behind false; claim READY without live backup; invent/renumber REQs; create parallel Drive code tree; bypass CAPTCHA/auth; scrape in CI against real accounts; merge red; ship another sparse shell and call it done.


7. Acceptance checklist (owner-facing)
From signed-in chatgpt.com, Full Export (and Incremental / Current Thread) works without first supplying a privacy-export ZIP; files land in chosen local archive.
Official export import still works.
Launcher toggles open/closed.
UI is recognizably in the PS quality band.
CI never live-scrapes personal ChatGPT by default; live client covered by mocks.
Docs/Drive/STATUS agree with tip SHA and honest readiness.
No IMPLEMENTATION_BLOCKED meaning “feature deleted.”
Owner complaints in §2 are each closed with evidence (PR + screenshot or test).


8. Brief prompt for the next GPT turn
Open Drive Doc OWNER DIRECTIVE — Restore live ChatGPT backup + PS UI/UX in folder 1LAJQ7qvIbJJ-idBNP7HCMUo-_IcugSRI. Execute it. Start at tip of priyanshusharmapc/ChatGPT-Backup-Manager-Script. Port live backup from legacy PS v2.3.14 (1eXbNsG9upoXPZBfeZHPudkYeQCqvaR8s + API-NOTES 1-pwf5fU7XyQ4icwD8yH8Y6Nm4PYGNMC-). Fix launcher toggle. Restore PS-grade UI. Do not ship another export-only shell.



End of OWNER DIRECTIVE.

