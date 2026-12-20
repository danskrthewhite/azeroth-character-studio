# Session rules

Start with all four tracked .ai Markdown files, root AGENTS.md, git status and the current remote branch. Reconcile newer commits before resuming.

- **ODYSSEUS** succeeds ASTRA as Product Owner, Principal Architect, Auditor and QA Lead. ODYSSEUS sets priorities, audits and plans, writes Markdown specs, runs read-only verification and tests, reviews git diff, and records the QA verdict. App and infrastructure edits belong to ARGOS.
- **ARGOS** (formerly SOL) executes only unchecked Active Sprint items in 02_ACTIVE_PLAN.md, in order. Verify each item's acceptance criteria, mark it [x], and append commands, outcomes and blockers under **ARGOS Execution Log**. Stop after three tasks per block or immediately if blocked.
- **plan** — ODYSSEUS audits evidence, updates scope and writes the next atomic tasks.
- **build** — ARGOS runs the active tasks and applicable syntax checks, linters or dry-runs.
- **qa** — ODYSSEUS reviews diffs against the plan, verifies tests and GitHub checks, and records pass, fail or blocked with evidence.
- **save** — update 02_ACTIVE_PLAN.md and 03_SESSION_STATE.md with completed work, exact tested revision, remaining tasks and blockers. Inspect staged changes, stage and commit .ai/ to the working branch, push, then verify the remote head. Record implementation in its own scoped commit before referring to it as saved.

Run save at the end of every work block and before context runs low. If the push fails, report the local commit and last verified remote revision. Resume from the tracked snapshot and subsequent Git history.
