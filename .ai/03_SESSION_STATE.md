# Session snapshot

- Repo: danskrthewhite/azeroth-character-studio, feature/character-content-packs, PR #10.
- All three Skyborne weapon tasks verified on 63efabaf92a8ee7e15e4065b483fef2ca69768ec. Exact job evidence is in the Sol Execution Log.
- High Order Skyborne Type 1, race/body 95/218, Forever build 1.60.1.71309. Retail 12.1.7.71319 Elune's Fury: item 190093, appearance 69614, display 194795, modifier 0.
- Drawn uses native point 1 on bone_236. Sheathed uses native point 26 on bone_204, with item sheath type 1 and transform override 0. Both native points were present. Each pose passed live Walk alignment, visible pixels at two samples, hide/restore and frozen-frame return. The exact Retail reference restored from the saved outfit.
- GitHub asset probe 47726171911 and independent feature checks 47726171856 passed. Handoff check 47727064130 passed on fe2651e. All 45 local tests and the build passed.
- The authentic result is scoped to the tested body, item and poses. Game binaries and screenshots stayed in the runner. ASTRA QA is next.
- Latest save: `git log -1 -- .ai/`.

### RESUME PROMPT

You are ASTRA. Sync feature/character-content-packs in danskrthewhite/azeroth-character-studio and read AGENTS.md and all four .ai/*.md files.
Run qa on the three authentic Skyborne weapon tasks and their GitHub checks, then record your verdict and next sprint.
Run save, push the handoff and report the verified remote revision.
