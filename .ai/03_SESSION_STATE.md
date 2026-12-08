# Session snapshot

- Repo and branch: danskrthewhite/azeroth-character-studio, feature/character-content-packs, PR #10.
- Implementation `fb4530aef6b2f9e54a2a4b4ca7cc0cfd9198fc1a`. The deferred decoder and its switch are excluded from standard builds. The explicit Vite `asset-probe` mode preserves the comparison. Authentic job 147172113247 verified both decoder modes, three identical appearance pairs and an identical Walk pose.
- Windows job 147173461032 (run 47976022067) passed both the Electron entry point and the actual packaged `Azeroth Character Studio.exe` after a full quit and restart with the HTTPS provider stopped. The new label survived, Blue was first displayed offline, red and blue pixels were verified, reset was exact and the restarted process made zero requests to the provider.
- The synthetic Windows 10.0.26100 x64 runner used Electron 39.8.10, Chromium 142 and SwiftShader. CacheStorage and Web Crypto were available on the real `file:` entry point. The pack stored 2,172 bytes. Unpackaged restart and switch took 1250/275 ms. Packaged restart and switch took 1128/344 ms. These measurements include harness overhead. The Windows portable artifact is 16130163551.
- On handoff `01547df`, the [Windows rerun](https://github.com/danskrthewhite/azeroth-character-studio/actions/runs/47976801052/job/147176055474) passed with zero provider requests in both modes. The 2,172-byte synthetic pack restarted and switched in 640/78 ms in unpackaged Electron and 675/70 ms in the packaged executable. The [independent check](https://github.com/danskrthewhite/azeroth-character-studio/actions/runs/47976801139) also passed.
- All 47 local tests, standard build, browser appearance runtime 47976022148 and independent feature check 47976022005 passed. Physical-device performance and authorized content delivery remain open. ASTRA QA is next. Latest save: `git log -1 -- .ai/`.

### RESUME PROMPT

You are ASTRA. Sync feature/character-content-packs and read AGENTS.md and all four .ai/*.md files.
Run QA on the probe-only decoder boundary and the synthetic desktop and packaged Windows offline checks. Record your verdict and next sprint.
Run save, push and report the verified remote revision.
