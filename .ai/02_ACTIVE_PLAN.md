# Character Studio tracker

## Completed features on the audited PR branch

- [x] Playable race catalog, live switches between exported appearances, data-driven native choices and explicit unavailable combinations.
- [x] Verified GLB loading, hashing and caching. Modular character packs, runtime catalog refresh, offline catalog fallback and cumulative release instructions.
- [x] Source-scoped equipment browser, saved outfits, skeletal attachments, per-slot visibility and independent weapon placements.
- [x] Camera and backdrop controls, animation playback and scrubbing, material atlas playback, freeze, PNG capture and showcase recording support.
- [x] Local character preset validation and storage helpers. NPC Studio browsing, animation and PNG capture are present on PR #10.
- [x] Automated component and browser checks. Project records prior Android and Windows prototype builds.

## Active Sprint — restore corrections

1. [x] In src/main.js, invalidate pending character restores when the saved selection changes or a newer restore starts. Check ownership before replacing the scene, outfit, name or status, including error paths. Exercise a delayed GLB and competing selections in tools/character-screen-smoke.cjs. Verify with the browser command below.
2. [x] In src/character-presets.js and src/item-browser.js, preserve valid manual outfit item IDs as planning notes through character save/load. Reuse the outfit format's validation, keep exact source/appearance checks for native references, and reject malformed legacy values. Extend test/character-presets.test.js and tools/character-screen-smoke.cjs to save with the existing manual ID instead of clearing it. Run `node --test test/character-presets.test.js test/equipment.test.js` and the plain browser fixture.
3. [x] In .github/workflows/appearance-runtime.yml run tools/character-screen-smoke.cjs against both plain and equipment-enabled fixtures in CI. Use an item-only fixture for assertions that expect Blue (the effects fixture renames it Animated). Verify both viewport results include hasItems:false and hasItems:true respectively. Run `npm run check && npm run build` and inspect the pushed workflow.

Browser verification in a disposable checkout: run `node tools/appearance-fixture.cjs && npm run build` (prefix the generator with `ACS_ITEM_FIXTURE=1` for equipment). Serve with `npx vite preview --host 127.0.0.1 --port 4173 --strictPort`, then run `node tools/character-screen-smoke.cjs`.

## Previous sprint — playable character saves

1. [x] Extend src/character-presets.js and test/character-presets.test.js to round-trip stable catalog race/body/appearance IDs, including fixed playable appearances, while reading existing v1 records. Verify with `node --test test/character-presets.test.js`.
2. [ ] Wire named character saving and selection into index.html, src/main.js and src/outfit-library.js. Capture the displayed playable appearance, native choices and current outfit. Restore only resolvable selections and surface unavailable records without partially applying them. Verify with `npm run check && npm run build`.
3. [x] Extend tools/character-screen-smoke.cjs to save, change, reload and restore a character and its outfit on both viewports. In a disposable checkout with Playwright/Chromium installed run `node tools/appearance-fixture.cjs && npm run build`, serve with `npx vite preview --host 127.0.0.1 --port 4173 --strictPort`, then run `node tools/character-screen-smoke.cjs`.

## Remaining milestones

- [ ] Authorized live content delivery, broader native customization combinations, verified retail gear on Skyborne, armor mesh variants, Bazaar and monthly item coverage.
- [ ] Authentic animated eyes and particles, dressed-character fidelity, Android/desktop performance and physical-device validation.

## Sol Execution Log

2026-12-06 — SOL completed all three tasks. Verified implementation: 29d118ccec4786a70c63976fcada3b189e5c0fe9 (identical tree to local browser-tested c23196f).
1. `node --test test/character-presets.test.js` passed 3/3, including a fixed appearance and a v1 record in the same library.
2. `npm run check && npm run build` passed all 38 tests and the production build. Saves use displayed playable identity and source-scoped equipment. Restore preflights selections before changing the editor.
3. Disposable worktree: `node tools/appearance-fixture.cjs && npm run build`, Vite preview on 127.0.0.1:4173, then `node tools/character-screen-smoke.cjs`. Repeated with `ACS_ITEM_FIXTURE=1`. All four runs passed (1200×900 and 390×844, plain and equipment fixtures). Verified reload, native color, unavailable appearance, slot visibility, weapon positions, and exact bow variant with the item fixture. Used Playwright with a workspace-installed Chromium executable. No sprint blockers.

GitHub Actions: appearance runtime run 47616455871 passed on implementation 29d118c. Independent feature checks run 47616531513 passed on handoff 861b187.

### Restore corrections — 2026-12-06

Implementation: `be672e21f8534f00fa3666a2d69661d7456a2eb4`. Its Git tree matches locally tested `85bc4e5`.
1. Delayed Red GLB: clearing the saved selection and starting a competing Blue restore both preserved the Blue model, name, outfit and status. Ran `node tools/character-screen-smoke.cjs` against the disposable plain-fixture Vite preview on both viewports.
2. Shared outfit validation preserves manual IDs and validates native references. `node --test test/character-presets.test.js test/equipment.test.js`: 9 passed. The plain browser fixture restored manual ID `12345` after reload at both widths.
3. `npm run check && npm run build`: 39 tests and the production build passed. Generated plain and item-only fixtures in a disposable checkout, built each and ran the character smoke on loopback port 4173. At 1200×900 and 390×844, plain reported `hasItems:false` and item-only reported `hasItems:true`; all four reported zero page errors. Inspected the published workflow: explicit fixture-mode assertions run before the separate effects build.

GitHub push checks on be672e2: independent feature checks 47619283126 and appearance runtime verification 47619283156 both passed. No blockers.

## Astra QA Verdict

Changes requested on handoff 384cdff (implementation 29d118c). Storage compatibility and the ordinary save/restore flow passed. ASTRA reran 38 tests, production build and the equipment-enabled browser smoke at 1200×900 and 390×844. Missing appearance rejection and exact bow restoration passed. GitHub appearance run 47616455871 passed on the implementation. Its independent run was cancelled. Independent run 47617085984 passed on the handoff with identical implementation files.

Reproduced in Chromium: display Blue, start restoring Red, delay its GLB, clear the saved-character selection, then release the response. Red replaced Blue and the UI reported “Character restored.” The preflight guard expires before the download completes. The manual ID field also produces a valid outfit draft that character validation rejects; the plain smoke explicitly clears it. CI currently exercises the character-save smoke only before enabling the equipment fixture.

Maintainability: reuse the existing request lifecycle and outfit validators. The nested restore callbacks and repeated JSON serialization in the catalog scan complicate review. No new state-management framework is warranted. Evidence covers fixtures, not authentic assets or physical devices.
