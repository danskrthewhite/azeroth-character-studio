# Session snapshot

- Repo: danskrthewhite/azeroth-character-studio, feature/character-content-packs, PR #10.
- Accepted implementation f518cfd674c4e4daf9b0c2b9a515a125ef6a7a55 and handoff 3a07143068bb52e18006ebaf172f344e8122d562. Authentic probe 47703015416 verified a Retail Human Type 1 skin-color change and pixel-exact reset. Source build 12.1.7.71319, native race/body 1/1, option 9, choices 1 and 2. Local 45 tests and build passed.
- Next: verify two native choices together on the same body, including both selection orders. Authentic equipment fit and current Trading Post inventory remain open. No live asset catalog was published.
- Latest save: `git log -1 -- .ai/`.

### RESUME PROMPT

You are SOL. Sync danskrthewhite/azeroth-character-studio on feature/character-content-packs and read AGENTS.md and all four .ai/*.md files.
Run build for the three combined native customization tasks in .ai/02_ACTIVE_PLAN.md. Verify and log each task, stopping after three tasks or when blocked.
Run save, push the implementation and updated .ai/ handoff, and report the verified remote revision and check results.
