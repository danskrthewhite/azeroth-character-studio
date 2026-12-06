# Character Studio tracker

## Completed features on the audited PR branch

- [x] Playable race catalog, live switches between exported appearances, data-driven native choices and explicit unavailable combinations.
- [x] Verified GLB loading, hashing and caching. Modular character packs, runtime catalog refresh, offline catalog fallback and cumulative release instructions.
- [x] Source-scoped equipment browser, saved outfits, skeletal attachments, per-slot visibility and independent weapon placements.
- [x] Camera and backdrop controls, animation playback and scrubbing, material atlas playback, freeze, PNG capture and showcase recording support.
- [x] Local character preset validation and storage helpers. NPC Studio browsing, animation and PNG capture are present on PR #10.
- [x] Automated component and browser checks. Project records prior Android and Windows prototype builds.

## Active Sprint — playable character saves

1. [ ] Extend src/character-presets.js and test/character-presets.test.js to round-trip stable catalog race/body/appearance IDs, including fixed playable appearances, while reading existing v1 records. Verify with `node --test test/character-presets.test.js`.
2. [ ] Wire named character saving and selection into index.html, src/main.js and src/outfit-library.js. Capture the displayed playable appearance, native choices and current outfit. Restore only resolvable selections and surface unavailable records without partially applying them. Verify with `npm run check && npm run build`.
3. [ ] Extend tools/character-screen-smoke.cjs to save, change, reload and restore a character and its outfit on both viewports. In a disposable checkout with Playwright/Chromium installed run `node tools/appearance-fixture.cjs && npm run build`, serve with `npx vite preview --host 127.0.0.1 --port 4173 --strictPort`, then run `node tools/character-screen-smoke.cjs`.

## Remaining milestones

- [ ] Authorized live content delivery, broader native customization combinations, verified retail gear on Skyborne, armor mesh variants, Bazaar and monthly item coverage.
- [ ] Authentic animated eyes and particles, dressed-character fidelity, Android/desktop performance and physical-device validation.

## Sol Execution Log

No SOL tasks executed under this plan yet.

## Astra QA Verdict

Baseline pass at GitHub 2199b1d. Local syntax and 37 tests passed. GitHub push runs 47614355440 and 47614355445 passed. Browser evidence uses fixtures. Active Sprint awaits implementation.
