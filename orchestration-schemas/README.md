# CBM orchestration

Before planning, dispatching, resuming or replacing a worker, read this file, active.json and the selected vN.json in full. Running `python orchestration-schemas/profile.py` from the workspace root prints the policy and these rules together. A README link alone cannot load another file into a model. Include the resolved policy and release guide path in every worker brief, especially in isolated checkouts. Stop dispatch if the files are missing, inconsistent or inaccessible.

For a fresh coordinator run `python orchestration-schemas/profile.py --brief` to print the selected policy, rules and release guide in one operation. For a copied project, carry the entire folder and place the startup directive in the destination README and AGENTS.md. Each independent project gets its own active.json.

## Selecting a profile

“Use orchestration version 3” means run `python orchestration-schemas/profile.py --use 3` once in the owning workspace, reread the result and report the selected roles. Use `--list` to discover versions and `--show 1` to preview. Only an explicit owner switch changes the selector. A request for just one run uses --show and a run-local override. Preserve current explicit account restrictions. A conflicting profile requires clarification before dispatch. Add a new version by copying a profile to vN.json, changing its version and roles, validating with --show N and then selecting it. Numbers are labels. v1 preserves December 11 and v3 is the December 15 choice. There is no invented v2.

## Keeping specialist use bounded

Read any consultation_policy in the selected profile as part of its routing rules. With v3 the expected number of Astra calls for a normal work session is zero. The coordinator checks prior decisions and records the reason before making a qualifying consultation. A specialist recommendation cannot authorize a change to owner scope. These are coordinator instructions, not a provider-side billing limit.

## Dispatch rules

- Current owner instructions take precedence. This selector replaces model routing in older prompts, plans, handoffs and worktrees. Never infer a provider from a model name. Verify the live provider, account, effort, model and quota without a paid probe. If a route cannot be verified, pause only that lane. Never consume a blocked account. Selection changes instructions, not the running model or account.
- Use the base for coordination, evidence, review and integration. Use the routine route for implementation, tests and mechanical documentation. Switch routine work only on explicit provider quota exhaustion, never on a timeout or test failure. Record exhaustion and reset evidence in the run log. Recheck on resume or reset. Never rewrite the profile to track quota. The fallback inherits no specialist role.
- Keep at most two implementation workers with disjoint ownership and one specialist slot. Only one desktop operator. Use the Orca orchestration skill for dispatch. Record task, base, worktree, version, provider, model, effort, permitted files, checks and result. Inspect prompts, diff and evidence before integration. Re-read selection before the next dispatch and stop conflicting work safely on a policy change.
- Resolve routine questions from the release guide. Escalate a consequential unresolved design choice once with a bounded question and evidence. Use fresh context for final UI review with the exact build, rubric and current captures.
- For Kiro, approve in-scope non-deletion prompts once in the originating terminal and verify clearance. No broad approvals. File deletion requires explicit owner approval. Synthetic tests by default. Signed-in actions require current authorization, confirmed profile, scope and build. No publishing or release authorization is implied.
