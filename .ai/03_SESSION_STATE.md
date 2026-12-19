# ARGOS developer recovery — 2026-12-20

- ARGOS succeeds SOL as developer. ASTRA remains architect and QA lead. Repository danskrthewhite/azeroth-character-studio, branch feature/character-content-packs. Prior ASTRA plan 5752f7c. The three unchecked tasks may already be implemented. Reconcile newer commits and local work before editing.
- e56e4edc6a3fd3c83379c34d3d08ffcf64ca0a0a implemented the coverage repair and packaged tests. Browser 50545456321, packages 50545456395 and independent checks 50545456331 passed. Native run 50545456308 failed Skyborne Hair.
- fbc9fec64403acb4bef23858a058626a3fbd8354 updated Forever to 1.60.1.71542 and its textures. Matrix 50548934925 passed 12/12 and independent checks 50548934935 passed 5/5. Windows passed. Android job 155973376944 in 50548934932 lost its WebView during weapon selection. Check latest attempts before retrying. Keep native and synthetic results separate.
- Developer closeout and ASTRA review remain pending. Preserve earlier SOL evidence under its original attribution.

### RESUME PROMPT

You are ARGOS, formerly SOL, developer for danskrthewhite/azeroth-character-studio. Sync feature/character-content-packs and read AGENTS.md, PROJECT.md and all four .ai Markdown files.
Reconcile e56e4ed and fbc9fec with the three Active Sprint tasks. Check Android run 50548934932, retry only outstanding recoverable failures and finish missing work without repeating completed changes.
Stop after this sprint or if blocked. Verify CI, log evidence and limitations, run save, push and report verified remote HEAD for ASTRA QA.
