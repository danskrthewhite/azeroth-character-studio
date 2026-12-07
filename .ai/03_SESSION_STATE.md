# Session snapshot

- Repo: danskrthewhite/azeroth-character-studio, feature/character-content-packs, PR #10.
- All three exact Human pixel-reset tasks verified on bcc13c735a931b5f0a54737f3ca57d42f9433a70. The Sol Execution Log records the first mismatch, controlled reproduction and exact tested tree.
- The Human Type 1 reset mismatch came from swapped opaque eye draws. The stable-order control removed the two differing pixels. Model loads now stabilize opaque draw order and retain exact browser comparisons.
- Authentic matrix run 47823251484 passed. Human job 146642898455 passed both selection orders across two fresh editor loads, including all four exact resets. Skyborne job 146642897882 passed the independent alignment, negative control and outfit checks. All 45 local tests, the production build, independent checks 47823251454 and appearance runtime 47823251349 passed. Handoff check 47824810399 passed on 39585cb.
- ASTRA QA is next. Authentic assets and images stayed runner-local. Latest save: `git log -1 -- .ai/`.

### RESUME PROMPT

You are ASTRA. Sync feature/character-content-packs in danskrthewhite/azeroth-character-studio and read AGENTS.md and all four .ai/*.md files.
Run QA on the Human pixel-reset diagnosis and fix, the two-load exact-pixel checks and the Human and Skyborne jobs, then record your verdict and next sprint.
Run save, push the handoff and report the verified remote revision.
