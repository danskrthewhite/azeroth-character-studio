# Character Studio tracker

Product acceptance follows the dressing-room flow in PROJECT.md, from live customization and gear changes through saved looks and image export.

Current product priority: sharper offline preview, detail-centered zoom and pan, and higher-resolution still export. Acceptance examples are in PROJECT.md.

## Completed features on the audited PR branch

- [x] Playable race catalog, live switches between exported appearances, data-driven native choices and explicit unavailable combinations.
- [x] Verified GLB loading, hashing and caching. Modular character packs, runtime catalog refresh, offline catalog fallback and cumulative release instructions.
- [x] Source-scoped equipment browser, saved outfits, skeletal attachments, per-slot visibility and independent weapon placements.
- [x] Camera and backdrop controls, animation playback and scrubbing, material atlas playback, freeze, PNG capture and showcase recording support.
- [x] Local character preset validation and storage helpers. NPC Studio browsing, animation and PNG capture are present on PR #10.
- [x] Automated component and browser checks. Project records prior Android and Windows prototype builds.

## Active Sprint — offline close-ups and higher-resolution photos

1. [x] Extend the existing orbit/pan/zoom in src/scene.js and its bindings in src/main.js. Focus on a picked visible detail, zoom close enough to fill the frame with an eye or weapon detail, and allow fine mouse/touch pan around that pivot. Preserve framing across same-body appearance loads; reset must recover the full body. In tools/studio-smoke.cjs and the existing appearance smoke verify close orbit, no near-plane cut through the selected surface, same-body frame continuity and reset on desktop/mobile layouts. Run studio and appearance runtime CI.
2. [x] Improve preview sharpness on high-density screens in src/scene.js. Size the actual drawing buffer to the visible viewport and supported device resolution with a bounded fallback for constrained GPUs. Preserve composition on resize/orientation change. In tools/studio-smoke.cjs record CSS and buffer dimensions at 1x and high DPR; use a detailed fixture to verify added visible detail at matching framing. Run `npm run check && npm run build` and studio runtime CI.
3. [x] Add an optional 7,680-pixel long-edge photo setting in index.html, src/capture-config.js, src/export.js and src/main.js. Check supported dimensions and export directly from the scene; keep the existing video presets. Preserve framing on success or GPU-limit failure and offer a supported still size. Extend test/capture-config.test.js and the offline smoke to decode portrait and landscape PNGs, check dimensions and framing, and verify capture after provider shutdown. Run `node --test test/capture-config.test.js`, `npm run check && npm run build` and applicable browser/packaged checks. Record actual tested sizes and device/runtime limits.

## Previous sprint — verify Blood Elf animation reuse on Skyborne

1. [x] In tools/asset-probe/playable-runner.js and .github/workflows/asset-probe.yml inventory native animation ID/variation, aliases or inherited sequences, available tracks and exported clips on High Order Skyborne Type 1 and the corresponding Retail Blood Elf body. Record exact products, builds and body IDs. Separate native absence from an export omission. Run the gated inventory and list a specific donor-only clip, or record that none is evidenced.
2. [x] In tools/asset-probe/ inspect verified skeleton keys, parentage, rest transforms and animated channel targets for that single clip. If a genuine missing sequence has an unambiguous mapping, prepare a runner-local test appearance using the Skyborne model and its own skeleton, retaining native clips. If there is no gap, verify native resolution for a shared sequence. If mapping is ambiguous, record the affected tracks and stop before applying it. Verify with a gated pack inspection and digest/identity checks.
3. [x] In tools/asset-probe/render-smoke.cjs exercise the supported result in the editor: select and scrub the candidate clip, check mapped joint motion at fixed samples, then return to the original native pose and verify its pixels. For a native-only outcome, assert no donor was added. Keep the existing Skyborne weapon regression green. Document exact scope and provenance in ASSETS.md; run the gated job and `npm run check && npm run build`. Keep game exports runner-local.

## Previous sprint — verify offline operation in the Android APK

1. [x] In .github/workflows/build.yml skip prototype packaging on documentation-only feature-branch handoffs, preserving manual runs and coverage for app, dependencies, fixtures, build config and runtime smoke changes. Keep the lightweight handoff checks. Verify trigger behavior against the paths changed by fb4530a and 01547df, then record the actual packaging and handoff outcomes at save.
2. [x] Exercise the existing Capacitor debug APK on an Android emulator. Reuse tools/appearance-fixture.cjs and the synthetic HTTPS catalog and assertions from tools/appearance-offline.cjs; isolate Android launch/force-stop in tools/android-offline-smoke.cjs or the existing harness. Install the selected body via the editor, apply a metadata-only update, force-stop without clearing app data, stop the provider, relaunch and select the previously unopened alternate. Verify the updated label, visible alternate, exact reset and zero offline provider attempts including startup. Keep any fixture trust configuration isolated from the shipped app.
3. [x] Wire the smoke into the existing Android workflow path in .github/workflows/build.yml. Build with `npm run check && npm run build`, `npx cap add android` and `bash gradlew assembleDebug` inside android; install the resulting APK on the emulator. Run the gated workflow and log APK/build identity, Android API, WebView version, payload size, restart/switch timings and provider request count. Fix any verified app-specific failure at its owner. Label emulator and synthetic evidence explicitly; physical-device and authentic-model performance remain separate gates.

## Previous sprint — verify offline operation in the desktop app

1. [x] Isolate the rejected deferred-decoding experiment in src/main.js and tools/asset-probe/render-smoke.cjs behind a probe-only build boundary. Keep the comparison reproducible and the standard build free of the experimental loader and window-controlled decoder switch. Run `npm run check && npm run build`, inspect the standard bundle and verify the gated comparison still matches appearance and Walk frames.
2. [x] Extend tools/appearance-offline.cjs or a focused desktop smoke sibling to exercise desktop.cjs through Electron’s real file-based entry point with an isolated persistent profile. Install a synthetic HTTPS pack, perform a metadata-only update, fully quit, stop its provider, relaunch and select a previously unopened appearance. Assert its updated metadata, correct pixels, exact reset and zero requests to the content host. Preserve desktop isolation and navigation settings. Run `npm run build` and the Electron smoke, recording the exact command and outcome.
3. [x] In .github/workflows/build.yml run the offline smoke against the executable produced by `npm run package:windows` on the Windows runner. Reuse the fixture and assertions. Fix any verified packaged-only failure at its owner. Log platform, storage availability, payload size and restart/switch timings; label synthetic measurements. Verify the Windows job and the normal appearance runtime checks. Keep fixtures and private exports out of the shipped package.

## Previous sprint — correct offline revision readiness and reduce switch latency

1. [x] In src/assets.js and src/main.js match readiness to the selected body’s installable catalog metadata and assets. Reuse snapshot serialization. When metadata changes with the same model digests, enable updating the snapshot, reuse verified models and preserve the old revision on failure. Extend test/asset-integrity.test.js and tools/appearance-offline.cjs with a changed label or native mapping: update, restart without provider, check the new metadata and zero model downloads. Run `npm run check && npm run build` and the synthetic appearance smoke.
2. [x] Profile the authentic Skyborne offline path with tools/appearance-offline.cjs and the gated probe. Time cache read/integrity, GLB parse and scene setup through displayed frame for each appearance; include cold first selection and a repeated switch. Compare like-for-like on the same runner. Keep diagnostics runner-local and preserve exact pixel and zero-request assertions. Verify via the gated Skyborne job; record individual timings and the measured largest contributor.
3. [x] Optimize the largest measured contributor in its owner (src/assets.js, src/main.js or the verified export path under tools/asset-probe/). Bound any added memory use and preserve digest verification, visual fidelity and stale-load cancellation. Compare baseline and candidate on the same fixture and runner configuration, including cold and repeat latency and memory cost. Run `npm run check && npm run build`, appearance runtime and the authentic matrix. If the candidate adds cost without reproducible benefit, retain the baseline and record the evidence.

## Previous sprint — install one playable character pack for offline use

1. [x] In src/assets.js and test/asset-integrity.test.js (or a focused sibling test), install all exported appearances of one selected playable body from an assembled v1 catalog into local storage. Reuse GLB integrity checks and deduplicate matching assets. Report completion only after catalog metadata and every required model are stored and readable. Cover interrupted writes, quota failure and retry without redownloading verified files. Retain the last complete revision on failure. Run `npm run check`.
2. [x] In index.html and src/main.js expose installation for the selected body with progress and a truthful “Ready offline” state. Restore an installed revision on restart without waiting for its provider. Render any included appearance through the existing picker. Recheck availability if local data is cleared. Keep normal streaming available. Run `npm run check && npm run build`.
3. [x] Extend tools/appearance-smoke.cjs and the gated Skyborne path in tools/asset-probe/render-smoke.cjs as needed. Install from a disposable catalog, close/reopen the editor with the content host unreachable, and select an alternate never opened before disconnecting. Verify Skyborne Flipped, Swept and Falcon, exact reset, and zero model requests to the host during offline use. Record stored bytes and elapsed time to first displayed frame and alternate display, with runner/platform. Verify synthetic desktop/mobile layouts plus the gated authentic case; distinguish browser CI from physical devices. Document the install flow in ASSETS.md. Keep game exports runner-local.

## Previous sprint — add one requested Skyborne hairstyle cumulatively

1. [x] In tools/asset-probe/playable-runner.js and .github/workflows/asset-probe.yml let a pack request additional choices for one native option by ID. Use the existing selection/export path. Check build, option membership and full resulting selection; reject unknown, duplicate or default requests clearly. Preserve existing Human combined cases and Skyborne appearance IDs. Verify with `node --check tools/asset-probe/playable-runner.js` and an invalid-choice fixture.
2. [x] Request Falcon (60819) alongside Swept (60818) for Forever Skyborne 95/218, Hair Style 9022. In .github/workflows/asset-probe.yml assemble default, existing alternate and additional choice through tools/assemble-character-catalog.mjs. Use a stable additional appearance ID independent of list order. In the gated job verify exact native selections, distinct digests and continuity of prior IDs/choices. Report any changed build or incompatible record.
3. [x] In tools/asset-probe/render-smoke.cjs select Swept and Falcon and reset to Flipped through the normal editor. Verify the three distinct frames at fixed pose, exact reset and correct source/body/choice, including on fresh load. In ASSETS.md show the data change for adding the next verified choice. Run `node --check tools/asset-probe/render-smoke.cjs`, `npm run check && npm run build` and the full authentic matrix. Keep assets runner-local.

## Previous sprint — add a second playable race through the customization pipeline

1. [x] In .github/workflows/asset-probe.yml and tools/asset-probe/playable-runner.js replace the customization path’s Human-only identity checks and emitted labels with explicit requested pack identity checked against the exported product, native race and body. Reuse existing catalog keys and tools/assemble-character-catalog.mjs. Keep current Human URLs/IDs and the Skyborne weapon job compatible. Verify with `node --check tools/asset-probe/playable-runner.js` and the existing Human matrix case.
2. [x] Add a gated High Order Skyborne Type 1 customization case to .github/workflows/asset-probe.yml using the same pipeline. Inspect Forever race 95/body 218 records for one visible native choice. Export and assemble default and alternate when available, retaining source build, full selections and distinct digests. If only a fixed appearance is evidenced, verify that record and document the limitation. An extraction failure is a blocker, not evidence of a fixed appearance. Keep exports runner-local.
3. [x] Verify the second pack in tools/asset-probe/render-smoke.cjs through the normal editor. Check source-scoped identity, alternate pixels and exact reset, or the sole verified appearance and absence of unsupported controls. Document the repeatable invocation in ASSETS.md. Run `node --check tools/asset-probe/render-smoke.cjs`, `npm run check && npm run build` and the authentic cases for Human, Skyborne customization and Skyborne weapon alignment. Record job IDs and actual coverage.

## Previous sprint — restore exact Human default pixels

1. [x] Diagnose the first Human Type 1 reset after Skin Color then Hair Style. In tools/asset-probe/render-smoke.cjs compare the baseline and restored capture: loaded appearance/digest, clip/time, camera, canvas size and differing pixel bounds. Keep images runner-local. Verify with `node --check tools/asset-probe/render-smoke.cjs` and the authentic Human job. Identify the first divergence; record a blocker if the cause cannot be isolated.
2. [x] Fix the demonstrated cause at its owner: tools/asset-probe/render-smoke.cjs for capture synchronization or src/main.js, src/animation.js or src/scene.js if editor state diverges. Preserve visible alternate changes and exact equality on reset and across both selection orders. Verify with the authentic Human job and `npm run check && npm run build`. Avoid fixed sleeps or retries that discard a mismatch.
3. [x] In tools/asset-probe/render-smoke.cjs exercise both selection orders again after a fresh editor load in the same Human job, comparing each reset to that load’s baseline. Reuse the existing scenario. Run the full .github/workflows/asset-probe.yml matrix on the final implementation and record passing Human, Skyborne and independent feature checks with revision and run IDs.

## Previous sprint — independently verify Skyborne weapon alignment

1. [x] In tools/asset-probe/prepare_skyborne_weapon.py preserve the original native attachment positions and their coordinate frame for points 1 and 26 in the runner-local evidence. Source them from customization-metadata.json independently of the compiled equipment manifest. Verify the gated fixture includes both points, native bone indices and the tested body/build.
2. [x] In tools/asset-probe/render-smoke.cjs compare the actual weapon world origin against that native point transformed by the animated joint and inverse bind matrix, accounting for the exported character frame. Retain the existing pixel, pose and saved-reference checks. Verify with `node --check tools/asset-probe/render-smoke.cjs` and the authentic browser job at two frozen samples and during Walk.
3. [x] In .github/workflows/asset-probe.yml or the existing smoke helper, exercise a runner-local negative control by perturbing one attachment offset while keeping the native evidence fixed. Require the alignment assertion to detect that specific error and the unmodified case to pass for both poses. Run the gated Skyborne job and `npm run check && npm run build`. Log measured distances, tolerance and the run ID.

## Previous sprint — verify one authentic Retail weapon on Skyborne

1. [x] Inspect origin/feature/native-item-extraction and the playable probe. In tools/asset-probe/ and .github/workflows/asset-probe.yml, export one verified Retail weapon and the target Skyborne body. Inventory the Skyborne bones, attachment nodes and transforms for drawn and sheathed poses separately. Record client build, body ID and exact weapon reference. Run the gated extraction job. Obtain the matching Blood Elf reference data for any missing attachment.
2. [x] Assemble runner-local catalogs using the existing manifest contracts. Use the Skyborne bone and attachment transform wherever present. For a missing bone or attachment, use the corresponding Blood Elf hierarchy and transform as a reference to map the pose onto the Skyborne skeleton. Record each pose’s native or reference-derived mapping. Verify alignment on the animated Skyborne body in tools/asset-probe/render-smoke.cjs; flag an unresolved pose individually and continue testing supported poses. Keep game binaries and images runner-local.
3. [x] Exercise the actual editor on the verified recipient: equip, draw, sheathe, hide and restore the exact Retail reference. Compare rendered frames at a fixed camera and pose, check attachment alignment while animating, and record fit evidence or a bounded failure in the execution log. Run the gated job and `npm run check && npm run build`. Report coverage only for the tested body, item and poses.

## Previous sprint — combine two native choices on one playable body

1. [x] Extend the gated Human Type 1 probe in tools/asset-probe/playable-runner.js and .github/workflows/asset-probe.yml to exercise Skin Color and a second verified visual option, preferably Hair Style. Discover IDs from the active build. Export default, each alternate alone, and both together when supported. Record actual selections and dependent changes. Run the gated extraction job and record source build, IDs and any unavailable combination.
2. [x] Replace the hard-coded two-file temporary pack construction in .github/workflows/asset-probe.yml with assembly from the verified export records. Reuse tools/assemble-character-catalog.mjs. Validate a unique complete native selection and digest for each emitted appearance. Keep the existing single-option probe usable and game binaries runner-local. Verify with the gated assembly step.
3. [x] In tools/asset-probe/render-smoke.cjs select the two options in both orders through the playable editor. Verify the same supported combined appearance and matching pixels at fixed framing and pose, then reset and compare with the original. Record coverage and any dependency blocker. Run the gated browser job and `npm run check && npm run build`.

## Previous sprint — verify one authentic playable customization end to end

1. [x] Inspect origin/feature/authentic-variants and the existing extraction workflow before editing. In tools/asset-probe/playable-runner.js and .github/workflows/asset-probe.yml, reuse the verified exporter path for one Retail playable body, its default appearance and one genuinely different native choice. Preserve native choice IDs and source build. Verify the runner syntax and run the gated probe for that body. Record the run or exact source/access blocker.
2. [x] Use the two verified exports to assemble a temporary v1 character catalog with the native choices and exact appearances (tools/assemble-character-catalog.mjs, tools/asset-probe/ and ASSETS.md). Reuse existing assembly and validation; change tools only where needed. Verify local GLB digests and that each choice resolves to its intended export. Keep game binaries out of Git and public artifacts.
3. [x] Drive the existing playable UI against that temporary catalog in tools/asset-probe/render-smoke.cjs or the existing authentic-variants smoke path. Select the alternate choice, verify a visible model change, restore the default and verify its original pixels. Record source build, IDs, CI run and outcome in the execution log; run `npm run check && npm run build`. If authorized exports are unavailable, record the blocker and stop before claiming authentic verification.

## Previous sprint — update equipment catalogs without rebuilding

1. [x] Define and validate a hosted equipment catalog containing the item-source index and attachment manifest. Reuse src/item-provider.js and src/equipment-assets.js parsers and inspect the existing feature/provider-bootstrap work before adding helpers. Document the contract in ASSETS.md. Test relative URLs, malformed sections, compatible bodies, and unchanged bundled defaults in test/equipment-renderer.test.js or a focused provider test. Verify with `npm run check`.
2. [x] Connect catalog loading, refresh, and bundled reset in index.html, src/main.js, src/item-browser.js, src/outfit-library.js and src/equipment-renderer.js. Validate both indexes before replacing either. Invalidate stale in-flight work and cached source data on revision changes, preserve saved outfit references, and refresh already-equipped assets even when their item IDs stay the same. Keep v1 hosted character catalogs working. Run `npm run check && npm run build`.
3. [x] Extend tools/appearance-fixture.cjs and tools/item-browser-smoke.cjs to serve two equipment revisions to the same built app. Verify a new acquisition-tagged variant becomes selectable, the updated attachment renders, and a malformed refresh preserves the working catalog and outfit on desktop and mobile. Run appearance-runtime CI and report the run and tested revision.

## Previous sprint — Bazaar and Trading Post item discovery

1. [x] Extend the v1 item catalog in src/item-catalog.js with optional provider-supplied acquisition metadata for Bazaar and Trading Post appearances. Preserve exact game-source/item/variant identity, support multiple origins and unknown provenance, and keep old packs readable. Document scope and a minimal example in ASSETS.md. Test mixed origins and legacy packs in test/item-catalog.test.js with `node --test test/item-catalog.test.js`.
2. [x] In src/item-browser.js and the existing catalog query, expose an acquisition filter when the selected catalog provides provenance. Return the matching variants, preserve normal slot/search/pagination behavior, and clear stale filters on game-source changes. Cover same-item variants with different origins. Run `npm run check && npm run build`.
3. [x] Extend tools/appearance-fixture.cjs and tools/item-browser-smoke.cjs with synthetic Bazaar, Trading Post and unknown-origin examples. On both viewports filter, equip a matching variant, and verify its saved reference. Verify the appearance-runtime workflow. Report actual content coverage separately; only verified provider records establish real membership or monthly availability.

## Previous sprint — shared equipment for playable bodies

1. [x] In src/equipment-assets.js and test/equipment-renderer.test.js add an optional, provider-declared list of compatible recipient body IDs per attachment. Resolve the same slot and exact source-scoped item reference. Prefer direct body entries, reject ambiguous inherited matches, and preserve v1 manifests without declarations. Verify with `node --test test/equipment-renderer.test.js`.
2. [x] Exercise the normal renderer path with synthetic Blood Elf and Skyborne body keys in test/equipment-renderer.test.js. Cover a weapon and a rigid armor attachment, missing attachment nodes, unrelated bodies and item-source collisions. Document the provider declaration and required fit/pose verification in ASSETS.md. Run `npm run check`.
3. [x] Extend tools/appearance-fixture.cjs and tools/item-browser-smoke.cjs to equip the Retail fixture on a declared Skyborne recipient, switch pose, and confirm the visible attachment and original item identity on both viewports. Run the existing appearance-runtime workflow and `npm run build`. Report authentic model verification separately when exports are available.

## Previous sprint — restore corrections

1. [x] In src/main.js, invalidate pending character restores when the saved selection changes or a newer restore starts. Check ownership before replacing the scene, outfit, name or status, including error paths. Exercise a delayed GLB and competing selections in tools/character-screen-smoke.cjs. Verify with the browser command below.
2. [x] In src/character-presets.js and src/item-browser.js, preserve valid manual outfit item IDs as planning notes through character save/load. Reuse the outfit format's validation, keep exact source/appearance checks for native references, and reject malformed legacy values. Extend test/character-presets.test.js and tools/character-screen-smoke.cjs to save with the existing manual ID instead of clearing it. Run `node --test test/character-presets.test.js test/equipment.test.js` and the plain browser fixture.
3. [x] In .github/workflows/appearance-runtime.yml run tools/character-screen-smoke.cjs against both plain and equipment-enabled fixtures in CI. Use an item-only fixture for assertions that expect Blue (the effects fixture renames it Animated). Verify both viewport results include hasItems:false and hasItems:true respectively. Run `npm run check && npm run build` and inspect the pushed workflow.

Browser verification in a disposable checkout: run `node tools/appearance-fixture.cjs && npm run build` (prefix the generator with `ACS_ITEM_FIXTURE=1` for equipment). Serve with `npx vite preview --host 127.0.0.1 --port 4173 --strictPort`, then run `node tools/character-screen-smoke.cjs`.

## Previous sprint — playable character saves

1. [x] Extend src/character-presets.js and test/character-presets.test.js to round-trip stable catalog race/body/appearance IDs, including fixed playable appearances, while reading existing v1 records. Verify with `node --test test/character-presets.test.js`.
2. [x] Wire named character saving and selection into index.html, src/main.js and src/outfit-library.js. Capture the displayed playable appearance, native choices and current outfit. Restore only resolvable selections and surface unavailable records without partially applying them. Verify with `npm run check && npm run build`.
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

### Shared equipment — 2026-12-06

Implementation `64493c1b88ee8f751fcb8e826a86228fb62341d9` matches the locally tested tree at `49f7719de313bd3b3da9ebf2ea1cde53ce388a68`.
1. `node --test test/equipment-renderer.test.js` passed all four tests after the resolver change. Verified direct precedence, ambiguous inheritance rejection, exact slot matching, declaration validation and legacy v1 compatibility.
2. `npm run check` passed all 41 tests. Renderer tests exercised Blood Elf and Skyborne weapon and rigid armor attachments, a missing node, an unrelated body, and exact item-source and modifier matching. ASSETS.md documents provider fit and pose checks.
3. `npm run build` passed. In a disposable checkout, ran `ACS_ITEM_FIXTURE=1 ACS_EFFECT_FIXTURE=1 node tools/appearance-fixture.cjs`, built and served Vite preview on 127.0.0.1:4173, and ran `node tools/item-browser-smoke.cjs` with workspace Chromium. Both viewports confirmed visible draw, sheathe and hide behavior, exact Retail identity after outfit reload and zero page errors. GitHub appearance runtime run 47639985333 and independent feature checks run 47639985393 passed.

GitHub independent feature checks run 47640236814 passed on handoff 9463535.

No sprint blockers. Browser and renderer evidence is synthetic. Authentic Retail-to-Skyborne fit and pose verification awaits authorized exports.

### Bazaar and Trading Post discovery

Implementation `42662fb9158d6ad8760cea30eef61adf0ab2967f` matches the locally tested tree at `2f05cd8231a0514b1664fdbfd27298e56b661715`.
1. `node --test test/item-catalog.test.js` passed four tests after the schema change. Verified legacy packs, unknown provenance, multiple origins and exact item identity. ASSETS.md documents the provider format and an example.
2. `npm run check && npm run build` passed all 43 tests and the production build. Verified same-item variants, slot and search composition, and pagination after filtering.
3. Ran `ACS_ITEM_FIXTURE=1 ACS_EFFECT_FIXTURE=1 node tools/appearance-fixture.cjs` and `npm run build` in a disposable checkout, then ran `node tools/item-browser-smoke.cjs` with workspace Chromium against Vite preview on 127.0.0.1:4173. Both viewports verified Bazaar, Trading Post and unknown variants, filter reset on game-source changes, and the exact saved Retail reference with zero page errors. GitHub appearance runtime run 47679223334 and independent feature checks run 47679223386 passed.

GitHub independent feature checks run 47679539749 passed on handoff c9ace00.

The bundled item-source index is empty. Authentic origin membership and current monthly availability still require verified provider records. No implementation blockers.

### Runtime equipment catalog delivery

Implementation `0920ecee68694ba1c59ab7f13178503587c2ac7e` matches the locally tested tree at `6e72804ed1c3e3a299f2d1e2a963881ae485f8b5`.
1. Inspected provider-bootstrap at `3caf831` and reused its v1 revision, items and equipment sections. `npm run check` passed 44 tests after the contract change. Verified relative URLs, malformed sections, compatible bodies and bundled defaults. ASSETS.md documents hosted delivery.
2. `npm run check && npm run build` passed. Refresh applies both validated indexes together, invalidates prior loads and source caches and reloads existing attachments. Reset restores bundled indexes. Final suite passed 45 tests, including a late attachment completion after an index change.
3. In a disposable checkout, ran `ACS_ITEM_FIXTURE=1 ACS_EFFECT_FIXTURE=1 node tools/appearance-fixture.cjs` and `npm run build`, then ran `node tools/item-browser-smoke.cjs` with workspace Chromium against Vite preview on 127.0.0.1:4173. Both viewports verified same-URL refresh, changed equipment pixels, a new Trading Post variant and its exact saved reference, preservation after malformed refresh, bundled reset and zero page errors. GitHub appearance runtime run 47684809162 and independent feature checks run 47684809144 passed.

GitHub independent feature checks run 47685061564 passed on handoff a5c5013.

No implementation blockers. Browser coverage is synthetic. Authentic equipment coverage and current availability still require verified provider records.

### Authentic playable customization

Implementation `f518cfd674c4e4daf9b0c2b9a515a125ef6a7a55` matches the locally tested tree at `f54eec514b9a2b5e95f7d4a6f9e577a4014b9599`.
1. Inspected `feature/authentic-variants` at `0e87705` and its successful Human job from run 47566255195. Reused the pinned exporter and restricted the branch probe to Retail Human Type 1. `node --check tools/asset-probe/playable-runner.js` passed. New run 47703015416 extracted both appearances on Retail build `12.1.7.71319`, native race/body `1/1`. Skin Color option `9` changed from choice `1` to `2` with all other native choices unchanged.
2. The same run used `tools/assemble-character-catalog.mjs` to validate and assemble one temporary v1 catalog containing the two local GLBs. CI confirmed distinct SHA-256 digests and loaded each appearance through the app. Workflow artifacts contain diagnostic metadata only.
3. `node --check tools/asset-probe/render-smoke.cjs` passed. The authentic editor smoke in job 146251134908 reported `nativeVariantChanged: true` and `nativeDefaultRestored: true` at the same camera and animation pose. The feature run 47703015517 passed. Local `npm run check && npm run build` passed all 45 tests and the production build.

GitHub independent feature checks run 47703667240 passed on handoff 68eea2a.

All three tasks verified. Authentic evidence covers one Retail body and one native option.

### Combined native customization — 2026-12-07

Implementation `a01da29596b55a3f3bebc8f644e2442857b794a1` matches the locally tested tree at `cdae2e0873f0cc2274c8da43bea46b235f9e4c0a`.
1. `node --check tools/asset-probe/playable-runner.js` passed. Gated run 47714384105, job 146287141768, verified Retail build `12.1.7.71319`, Human Type 1, native race/body `1/1`. Skin Color option `9` changed `1 → 2` and Hair Style option `11` changed `44 → 45`. All four combinations exported. Each selection contained 11 native choices, with no dependent changes or unavailable cases.
2. The same job assembled the temporary v1 catalog from the verified records. All four complete selections and GLB SHA-256 digests were distinct. Digest prefixes: default `c796d5f3`, Skin Color `7d88366f`, Hair Style `61583416`, combined `773c0cac`. Game binaries remained runner-local. Manual single-option mode remains available via the workflow input.
3. `node --check tools/asset-probe/render-smoke.cjs` passed. The gated editor smoke reported `nativeCombinedOrderIndependent: true` and `nativeDefaultRestored: true`. Both orders matched the combined appearance and its canvas pixels, and reset restored the original pixels after each order. `npm run check && npm run build` passed all 45 tests and the production build. Independent GitHub feature checks run 47714384149 passed.

GitHub independent feature checks run 47715376558 passed on handoff 31525d3.

All three tasks verified. Authentic evidence covers one Retail body and the recorded combination.

### Authentic Skyborne weapon — 2026-12-07

Implementation `63efabaf92a8ee7e15e4065b483fef2ca69768ec` matches locally tested tree `f8d83939c2024d9972c78f45dccea0854dc7ae5f`.
1. Inspected native-item-extraction at `689b4e2` and the prior drawn proof in provider-bootstrap run 47604071177. Gated extraction job 146322538696 revalidated Elune's Fury against Retail `12.1.7.71319`: source Retail, item `190093`, appearance `69614`, display `194795`, modifier `0`, model file `4238847`, texture file `4239136`. Forever `1.60.1.71309` exported High Order Skyborne Type 1, race/body `95/218`, with 250 bones and 18 inventoried attachment points.
2. Job 146324849084 validated runner-local catalogs using existing parsers. Drawn uses native point `1` on `bone_236`. Sheathed uses native point `26` on `bone_204` with Retail sheath type `1` and matrix override `0`. Both mappings use the original Skyborne transforms, so neither required Blood Elf data. Both maintained joint alignment during live Walk (ID 4 variation 0), with zero measured anchor error at the sampled frames.
3. The same job verified visible weapon pixels at two fixed-camera animation samples per pose, distinct drawn and sheathed placement, hide/unhide and frozen-frame return. The editor equipped the exact Retail item, saved it, removed it and restored the exact reference from the outfit. Game models and screenshots stayed runner-local. Probe syntax checks, `npm run check` (45 tests) and `npm run build` passed. A disposable synthetic browser run independently exercised the same assertions.

Final GitHub asset probe run 47726171911 and independent feature checks run 47726171856 passed. The earlier run 47725438485 passed its Skyborne extraction job but failed the companion Human pixel-reset assertion. That companion job passed on the final implementation. No open pose blockers within the verified body, item and Walk animation. Handoff check 47727064130 passed on fe2651e.

### Independent Skyborne alignment — 2026-12-07

Implementation `81549910735febc9bbbcea6a6ecf035ae9ebdbcd` matches locally tested tree `0f64496b8d6483ea13b85a2adb08a26a6def0a0f`. The targeted authentic Skyborne job 146593764587 in asset probe run 47808860012 passed.
1. The fixture read both raw attachment positions directly from `customization-metadata.json`, with the M2/SKEL model bind frame recorded as X-right, Y-forward, Z-up. The gated mapping report confirmed Forever build `1.60.1.71309`, native body `218`, point `1` on bone index `236` at `[0, 0, 0]`, and point `26` on index `204` at `[-0.2144844830, -0.2611111403, 1.9678189754]`. Both points are native to Skyborne.
2. `node --check tools/asset-probe/render-smoke.cjs` passed. The browser converted the raw point to glTF axes, applied the GLB joint inverse bind matrix and animated joint world matrix, then compared the result against the rendered weapon origin. Drawn and sheathed each recorded distances of `0` at frozen Walk samples `20%` and `70%` and during live Walk. The pixel, hide/restore, pose and saved-reference checks passed.
3. At the frozen drawn sample, a `+0.05` shift on local X produced distance `0.04999979929295172` against tolerance `0.0001` exported model units. The native reference stayed fixed and the alignment assertion rejected the shift. Both unmodified poses passed. A synthetic transformed-root test also measured `0` before perturbation and approximately `0.05` after. `npm run check && npm run build` passed all 45 tests and the build.

GitHub independent checks run 47808860033 passed. The aggregate asset-probe run is red because companion Human job 146593765162 failed its default pixel-reset assertion. The Skyborne job passed and is scoped to High Order Type 1 and the exact Retail Elune's Fury appearance (`190093/69614/194795`, modifier `0`). Handoff check 47810176269 passed on 6590438.

### Exact Human default pixels — 2026-12-07

Implementation `bcc13c735a931b5f0a54737f3ca57d42f9433a70` matches the locally tested commit `60c67a2d89d30aa242de56e702276f7ce24d51c1`.
1. `node --check tools/asset-probe/render-smoke.cjs` passed. Runs 47817327968 and 47818568589 reproduced a two-pixel mismatch in inclusive bounds `[502,160,503,163]`, maximum channel difference `31`, across the two selection orders. Both captures had the same default GLB digest `c796d5f3…`, native selections, paused Stand (ID 0 variation 0) at time 0, bone matrices, camera/world projection and 860×736 canvas at DPR 1. The direct WebGL readback had the same mismatch. In run 47821765945, Human job 146637791668 reproduced the first reset mismatch and showed opaque `Eyes1` and `EyeGlowB1` swapping draw order. A stable traversal-order control produced zero differing pixels.
2. Model load now gives default-order opaque meshes stable traversal order while leaving transparent and transmissive meshes on their existing sort path. The probe retains exact PNG comparisons for visible alternates, combined order independence and each reset. All 45 tests and the production build passed.
3. Full asset-probe run 47823251484 passed. Human job 146642898455 checked Skin Color → Hair Style and Hair Style → Skin Color in each of two fresh editor loads. Both combined frames matched exactly within each load, and all four resets matched their own baseline. Skyborne job 146642897882 passed both native weapon poses, its negative control and outfit restore. Independent feature run 47823251454 and appearance runtime run 47823251349 passed.

GitHub handoff check 47824810399 passed on 39585cb.

No remaining blockers for the verified Human and Skyborne fixtures. Authentic models and images stayed runner-local.

### Second native customization race — 2026-12-07

Implementation `eaa0525cf0d6388fb9ba313bbd64b98f67dfd279` matches the locally tested commit `cf13aef39f6f9a9b670350ecbd0ff3b02b509d6c`.
1. The shared exporter and assembler now validate the requested product, race and body before emitting the existing source-scoped catalog IDs and labels. `node --check tools/asset-probe/playable-runner.js` passed. Human job 146709115517 preserved the four digests and IDs under `retail:human/male` on Retail `12.1.7.71319`.
2. Skyborne customization job 146709115541 verified Forever `1.60.1.71309`, race/body `95/218`, catalog `forever:skyborne/male`. The client exposed 25 Hair Style choices under option `9022`. Flipped `60817` changed to Swept `60818` with the other 15 active choices unchanged. Default and alternate digests were `c96dc5c806dcf34e8728e437542f9b5cfa2428f8f0d8b5e686fdb780fd53eed0` and `6c33b2092558ac02f3f68d916d1c31e0a55d8eb7e2f5998dfe6af9527cf6052c`. Both files stayed runner-local.
3. `node --check tools/asset-probe/render-smoke.cjs`, `npm run check` (45 tests) and `npm run build` passed. Asset probe matrix 47842377588 passed: Human verified both selection orders and exact resets on two fresh loads, Skyborne Hair Style changed visible pixels and reset exactly on two fresh loads with the correct Forever identity, and Skyborne weapon job 146709114918 passed both poses, the negative control and outfit restore. Independent feature check 47842377548 passed. ASSETS.md records the repeatable invocation.

GitHub handoff check 47844676759 passed on 3db665c.

No blockers. Skyborne customization coverage is one body and the recorded alternate.

### Cumulative Skyborne hairstyles

Implementation `46d1c055f5b4cff09f1bfc49e2a7a33d9ed732be` matches the locally tested commit `235443270d1d93964e7085e63665afcb71ed572e`.
1. The shared probe validates the requested Forever build and exact native option and choice membership before export. `node --check tools/asset-probe/playable-runner.js` and `node --test test/playable-probe.test.js` passed. The fixture rejects unknown options and choices, duplicates, the default and a changed build. Existing Human combined cases use the prior selection path.
2. Authentic job 146732358980 verified Forever `1.60.1.71309`, race/body `95/218`, catalog `forever:skyborne/male`, Hair Style option `9022`. Flipped `60817` kept `default` and digest `c96dc5c8…`. Swept `60818` kept `variant-1` and digest `6c33b209…`. Falcon `60819` used `choice-9022-60819` and digest `fa6ef1a2eac9232f6893858152177db162e7ed2123e645b808e07f660742c8eb`. The two prior digests were unchanged from run 47842377588. All three full selections had 16 native choices. Only Hair Style differed.
3. Two fresh editor loads verified the exact Forever body, source and native choices, three distinct frames at a fixed animation pose, and exact reset to Flipped after each alternate. `node --check tools/asset-probe/render-smoke.cjs`, `npm run check` (46 tests) and `npm run build` passed. The full authentic matrix 47849002793 passed, including Human customization job 146732359193 and Skyborne weapon job 146732358457. Independent feature check 47849002882 passed. ASSETS.md shows the data change for the next exact choice.

[GitHub handoff check 47851276914](https://github.com/danskrthewhite/azeroth-character-studio/actions/runs/47851276914) passed on `baa34dc`.

No blockers. Coverage is Flipped, Swept and Falcon on the verified Type 1 body. Game binaries and screenshots stayed runner-local.

### Offline playable character packs — 2026-12-08

Implementation `c0b258d35760e11b116887152e3948fd8f287f0a` has the same tree as locally tested `538cc5f1b581de987e1401d89001d89266bd8540`.
1. `npm run check` passed (47 tests). The storage test verifies digest deduplication, interruption, a model-write quota failure, a catalog-write quota failure, local retry, and continued availability of the prior complete pack. A stored-only read rejects missing assets without contacting the provider.
2. `npm run check && npm run build` passed. The selected body can be installed from the Character panel. The UI reports progress and byte count after persistence, restores the installed body on startup, and clears Ready offline on detected storage loss. Normal catalog streaming remains available.
3. Probe syntax checks passed. In a disposable checkout, `node tools/appearance-fixture.cjs && npm run build`, Vite preview on loopback port 4173, and `node tools/appearance-smoke.cjs` passed. Chromium 141 headless on Linux 6.18.64 x64 (SwiftShader) stored 2,164 bytes (1,352 model + 812 catalog) at each viewport. At 1200×900, restart to Red was 165 ms and changing to previously unopened Blue took 34 ms. At 390×844, Red was 178 ms and Blue took 34 ms. A restarted browser process with the same profile recovered from local storage after the HTTPS host shut down. Each exact-pixel reset passed, each recorded zero model requests, and both detected storage clearing. These are browser measurements and exclude browser process startup.

Authentic Skyborne hairstyles job 147105912064 in matrix 47955973501 passed on Forever build `1.60.1.71309`, race/body `95/218`, Hair Style `9022`. Flipped `60817` loaded after a complete Chromium restart with the HTTPS content host shut down. Swept `60818` and Falcon `60819` were downloaded during installation and first displayed offline. They produced distinct frames and each reset reproduced Flipped's exact pixels. No model or catalog requests went to the host. Chromium 141 headless on an Ubuntu 24.04 GitHub runner (Linux 7.0.0-1018-aws x64, SwiftShader, 1200×800) stored 330,939,022 bytes (330,927,300 model + 11,722 catalog). Navigation to the Flipped frame took 2,744 ms. Picker change to displayed frame took 2,725 ms for Swept and 2,633 ms for Falcon. Timing ends after two animation frames following the editor's model-ready status. Browser storage overhead and physical-device performance were outside this measurement.

The full authentic matrix 47955973501 passed, including companion jobs for Human customization (147105911954) and Skyborne weapon alignment (147105911531). Independent feature check 47955973472 and appearance runtime verification 47955973511 passed. CI job 147105911821 also measured 2,164 bytes on Ubuntu 24.04 x64 with Chromium 141 headless. Restart and alternate display took 355/252 ms at 1200×900 and 323/37 ms at 390×844, with exact reset and zero offline model requests. No sprint blockers. Game exports stayed runner-local.

[GitHub handoff check 47957716398](https://github.com/danskrthewhite/azeroth-character-studio/actions/runs/47957716398) passed on `dcd04a3`.

### Offline catalog revisions and switch latency — 2026-12-08

1. Baseline implementation `d7894e64e500b93050962c077c3f7718c8f97c13` matches local tree at `06530c0`. The update predicate uses the same canonical playable-body serialization as installation. `npm run check` (47 tests) and `npm run build` passed. The storage regression checks a renamed appearance with the same digest, a rejected snapshot write, successful retry, and no new model downloads. `node tools/appearance-smoke.cjs` passed in the disposable Vite preview at 1200×900 and 390×844, including the updated label after restart with the provider stopped, zero model requests and lost-storage detection. Appearance runtime 47966601666 and independent check 47966601815 passed.
2. Authentic Skyborne profile 147141876153 (run 47966601673) passed on Chromium 141 headless with SwiftShader, Ubuntu x64 (Linux 7.0.0-1018-aws), 1200×800. Profile timings below are cache read + SHA-256 integrity / GLB parse / scene setup / presentation / input to displayed frame, in ms. Startup is measured from navigation. Parsing was the largest component for every sampled load. Resets retained exact Flipped pixels and the offline editor made zero model or provider requests.

| Selection | Cache + integrity | Parse | Setup | Present | Total |
|---|---:|---:|---:|---:|---:|
| Restart into Flipped | 459 | 1382 | 215 | 250 | 2489 |
| First Swept | 713 | 1380 | 233 | 234 | 2563 |
| First Falcon | 695 | 1352 | 221 | 230 | 2501 |
| Repeat Swept | 692 | 1370 | 222 | 224 | 2511 |
| Repeat Falcon | 666 | 1370 | 218 | 223 | 2478 |

3. The first experiment (`39e22d9`, authentic job 147145484382) attempted lossless reuse of identical packed animation accessors. All three native exports produced zero eligible redirects, so the parity check correctly stopped that comparison. Removed the unused rewrite. The next comparison implementation `0081a213fdaa75de6056b04ede0a99e6c07c3b82` matches the local tree at `27bbc00`. It loads only the initial clip eagerly in the experimental loader, holds no additional models, limits the experiment to verified offline GLBs at most 128 MiB, and resolves other clips on demand. A newer clip selection or replacement model supersedes an in-flight lookup. Both loader modes passed the synthetic offline fixture with identical hairstyle and Walk frames. Probe syntax checks, `npm run check` (47 tests) and `npm run build` passed. Same-runner authentic Skyborne job 147149240280 (run 47968784255) passed on Ubuntu x64 (Linux 7.0.0-1020-azure), Chromium 141 headless, SwiftShader, 1200×800. Both modes used the same 330,939,022-byte installed payload and a fresh Chromium process, with the HTTPS content host shut down. Modes matched all three appearance frame hashes and the Walk pose hash, restored exact baseline pixels and made zero provider/model requests.

| Same-runner selection | Baseline parse (ms) | Deferred parse (ms) | Baseline to frame (ms) | Deferred to frame (ms) |
|---|---:|---:|---:|---:|
| Restart into Flipped | 1668 | 494 | 3048 | 1892 |
| First Swept | 1562 | 486 | 3010 | 1875 |
| First Falcon | 1565 | 452 | 2917 | 1727 |
| Repeat Swept | 1565 | 500 | 2825 | 1862 |
| Repeat Falcon | 1554 | 447 | 2834 | 1758 |
| First Walk selection | — | — | 75 | 105 |

Renderer measurements use CDP JavaScript heap plus backing storage. After the same final Walk pose and an explicit GC, the baseline retained 80,465,267 bytes (76.7 MiB) and the candidate retained 180,143,059 bytes (171.8 MiB), an increase of 99,677,792 bytes (95.1 MiB). Largest post-frame samples were 518.9 MiB baseline and 455.3 MiB candidate. These are point-in-time renderer measurements and omit GPU memory and process RSS. Keep eager decoding as the default because the deferred parser retains substantially more memory for the active model. The probe keeps the reproducible comparison. Browser runtime 47968783971 and independent feature check 47968784212 passed. Full authentic matrix 47968784255 passed, including Human customization job 147149240393 and Skyborne weapon alignment job 147149239958. No sprint blockers.

[GitHub handoff check 47970462789](https://github.com/danskrthewhite/azeroth-character-studio/actions/runs/47970462789) passed on `9199503`.

### Desktop offline restart — 2026-12-08

1. Isolation commit `39474bf3e21fc6c7adc23c204e9b40522fcaeb11` matches local tree `4e91afe`. Vite enables the deferred decoder only with `npm run build -- --mode asset-probe`. `npm run check` (47 tests) and `npm run build` passed. `rg -l 'ACS_deferred_animations|deferOfflineAnimations|reportModelLoad|Animation load failed:' dist` found no matches in the standard build. The probe build contained its decoder and switch markers. Authentic job 147172113247 (run 47975610659) passed. The baseline reported all nine loads eager, the candidate all nine deferred. All three appearance frame hashes and the Walk pose hash matched exactly. Each mode restored the exact baseline and made zero offline model requests.
2. Implementation `fb4530aef6b2f9e54a2a4b4ca7cc0cfd9198fc1a` matches local tree `bdd0bc0`. After `npm run build`, Windows job 147173461032 ran `node tools/desktop-offline-smoke.cjs` through the real Electron entry point. The HTTPS fixture was generated in a temporary directory, and the app used an isolated persistent profile. A label-only update preserved the model downloads, then a different process reopened the changed pack after the provider stopped. Blue was first displayed offline, and the test checked the actual red and blue pixels, exact reset, persisted snapshot, storage-loss detection and zero provider requests in the full restarted process network log. The local headless Linux attempt could not open an Electron window. The same fixture's focused browser checks passed on both local viewports. The local full browser script stopped when its unrelated screenshot download was canceled. The full standard appearance runtime run 47976022148 passed.
3. The same Windows job ran `npm run package:windows`, then `node tools/desktop-offline-smoke.cjs --executable "release/Azeroth Character Studio-win32-x64/Azeroth Character Studio.exe"` and verified `app.isPackaged`. Windows Server 2025 x64 (10.0.26100), Electron 39.8.10, Chromium 142, SwiftShader, configured window 1280×850. Both modes loaded the real `file:` entry point with CacheStorage and Web Crypto available in a secure context. Context isolation and sandbox were enabled and renderer Node integration was disabled. The packaged test passed the same pixels, restart, metadata and network assertions with the provider stopped. No packaged-only failure was observed. Independent checks run 47976022005 passed. The portable artifact (16130163551) was uploaded after both tests. Synthetic models and test profiles were created outside the package.

| Synthetic Windows scenario | Restart to displayed Red Updated | Switch to first displayed Blue | Stored payload |
|---|---:|---:|---:|
| Unpackaged Electron | 1250 ms | 275 ms | 2,172 bytes |
| Packaged executable | 1128 ms | 344 ms | 2,172 bytes |

Stored payload is 1,352 model bytes plus 820 catalog bytes. Restart timing runs from relaunch invocation through the model-ready check and two animation frames. Switch timing starts before the Playwright picker action and includes the same frame wait. These measurements include harness overhead and use a synthetic fixture on a hosted Windows runner.

On handoff `01547df`, the [Windows rerun](https://github.com/danskrthewhite/azeroth-character-studio/actions/runs/47976801052/job/147176055474) passed with zero provider requests in both modes. The 2,172-byte synthetic pack restarted and switched in 640/78 ms in unpackaged Electron and 675/70 ms in the packaged executable. The [independent check](https://github.com/danskrthewhite/azeroth-character-studio/actions/runs/47976801139) also passed.

### Android APK offline restart — 2026-12-08

1. The prototype workflow now ignores Markdown-only pushes and retains manual dispatch. Replayed changed paths with `git diff-tree --no-commit-id --name-only -r`: `fb4530a` changes the workflow and fixture/smoke scripts and is included. `01547df` changes only two handoff Markdown files and is excluded. The implementation push triggered Prototype builds 48012579849. This save contains only the two handoff Markdown files, so the prototype path filter excludes it. The independent handoff workflow keeps its existing trigger.
2. Android smoke reuses the synthetic HTTPS pack and editor assertions from the Windows/browser smoke. It installs the generated APK, compares the installed package hash, uses an ADB reverse mapping and configures trust for the ephemeral fixture certificate on the disposable emulator only. It force-stops without clearing application data and validates a new WebView PID. After stopping the HTTPS server, it counts TCP attempts from before relaunch, with a successful positive control on the same reverse route. First Android job 147288250701 reached the updated model after relaunch and failed the WebView screenshot color assertion. Job 147291043716 verified both displayed colors through native Android screenshots, then failed exact equality on the compositor crops. The final smoke uses native Android captures for visible red/blue/red and compares the Android app's drawn WebGL buffers for exact reset. The final check also verified storage-loss detection, no model redownload during the metadata-only update, first selection of Blue after force-stop and zero offline provider attempts and model requests.
3. Final implementation `cd229fc5b3e3ae6adf40a74a8deea78786a954dd` matches local tree `ae72b4c`. `npm run check` (47 tests), `npm run build` and smoke syntax checks passed. In Prototype builds 48012579849, Android job 147293842856 passed `npx cap add android`, `bash gradlew assembleDebug` and `node tools/android-offline-smoke.cjs android/app/build/outputs/apk/debug/app-debug.apk`. Package `com.azerothstudio.character`, built APK SHA-256 `f50c9811ba4646d9bc2cd559c831e656eb256c50c521d8731a3c85064aa9b7e9` matched the installed APK. The verified APK was uploaded as artifact 16146771997. Windows job 147293843402, browser appearance runtime 48012579936 and independent checks 48012579925 passed.

Android 14 / API 34 x86_64 emulator `sdk_gphone64_x86_64` (build `UE1A.230829.050`), WebView `113.0.5672.136`, viewport 349×672 CSS pixels at DPR 1. Secure HTTPS WebView origin had CacheStorage and Web Crypto. The synthetic pack stored 2,172 bytes (1,352 model + 820 catalog). Restart into Red Updated took 7,461 ms from relaunch invocation. First offline switch to Blue took 956 ms from the picker action. Both measurements end after the model-ready check and two animation frames and include ADB/Playwright harness overhead as applicable. Native frames and fixture keys remained runner-local. No sprint blockers. Physical-device and authentic-model Android performance remain open.

The Markdown-only handoff `44e0dc2` skipped prototype packaging and passed [independent feature checks 48013454982](https://github.com/danskrthewhite/azeroth-character-studio/actions/runs/48013454982).

### Skyborne and Blood Elf animation comparison — 2026-12-08

1. Authentic inventory job 147569799945 in run 48092546479 compared Forever `wowf` build `1.60.1.71309`, race 95 / body 218, with Retail `wow` build `12.1.7.71319`, race 10 / body 19, both Type 1. Skyborne uses the M2 source with 395 native sequences and 394 channel-bearing GLB clips. Blood Elf has 407 SKEL sequences and 405 channel-bearing clips. The inventory includes native alias chains, external animation IDs and inline track counts. It found 11 donor-only exported sequences and no shared native export omissions among the Retail playable clips. It selected EmoteDance ID 69 variation 3, with 254 tracks across 163 joints, as the sole candidate. The earlier attempt 147558632757 reached the Skyborne export but rejected the empty donor manifest. The probe was corrected to pass a valid batch input before comparison.
2. The same gated job mapped 163/163 animated donor joints by unique native key or CRC, corresponding parent chains and equivalent pivot and glTF local rest transforms within 1e-5 exported units. No unsupported tracks remained. SHA-256 verified Skyborne GLB `c96dc5c806dcf34e8728e437542f9b5cfa2428f8f0d8b5e686fdb780fd53eed0` and Retail donor GLB `c3fd37ae35f3981324a60af5f7c4fd3c51c494d97ec1b3520a945dc7e3b2586f`; runner-local candidate digest `5230890f3385b3ddddf081c4bddca80ccf839c91b7b717c64bd5fb3f9901de30`. The candidate appends one clip and preserves every native animation entry. Mapping and sequence evidence are in [the runner report](https://github.com/danskrthewhite/azeroth-character-studio/actions/runs/48092546479/artifacts/16182511453). A synthetic check also verified the binary append and rejection of changed ancestry or rest positions.
3. `npm run check` (47 tests), `npm run build`, probe JS syntax and Python compilation passed. The first editor check failed before playback because the expected menu omitted the existing trackless FacePose ID 808 variation 0. Revision `4afe88932a593f30aeb4140173131f698ba2e9e2` (local `bb74e10`) asserts all original entries. Gated browser job 147573771980 in run 48093651172 passed. It kept the 395-entry native menu in its original order, appended only the donor fixture clip, scrubbed 20% and 70%, and saw all 163 mapped joints move and the rendered pose change. Returning to native Stand ID 0 variation 0 reproduced its exact pixels and original menu. The Skyborne weapon alignment, negative control and outfit restore passed in the same job. Independent feature check 48093650768 and Prototype builds 48093650738 passed.

The final gated [mapping report](https://github.com/danskrthewhite/azeroth-character-studio/actions/runs/48093651172/artifacts/16182712642) gives Root 1 → 1 (key 26, CRC 3066451557, parent 0), Pelvis1 2 → 2 (key 51, CRC 727987715, parent 1), and SpineLow 3 → 3 (key 4, CRC 40275131, parent 1) as examples. The candidate stayed runner-local. No sprint blockers.

All three [authentic asset jobs](https://github.com/danskrthewhite/azeroth-character-studio/actions/runs/48093651172) passed, covering Human customization, Skyborne hairstyles, and the Blood Elf donor animation and Skyborne weapon regression. The Markdown-only handoff `f416eab` passed [independent feature checks 48095144834](https://github.com/danskrthewhite/azeroth-character-studio/actions/runs/48095144834).

### Offline close-ups and higher-resolution photos — 2026-12-09

Implementation: `6c61ffa94777c22251207be5af97d4eac59dfea5`. Verified from ASTRA's handoff `a5150a2`.

1. In the synthetic production appearance smoke, **1200 × 900** mouse and **390 × 844** touch layouts picked the model surface, zoomed and panned, switched Red → Blue → Red, recovered exact close-up pixels, and reset to exact full-body pixels. The isolated Studio scene also orbited and panned a selected surface via mouse and touch at 0.01588 scene units from the pivot with a 0.000318 near plane. The center stayed RGBA [255, 102, 0, 255] throughout.
2. Headless Chromium 141.0.7390.37 with SwiftShader reported an **8192 × 8192** viewport limit and **8192 px** renderbuffer limit. At **600 × 337.5 CSS px**, the actual landscape drawing buffers were **600 × 337** at 1× and **1800 × 1012** at 3×. After resizing to portrait at **337.5 × 600 CSS px**, they were **337 × 600** and **1012 × 1800**. At the same landscape framing, the sampled stripe transitions rose from **319 to 639**. The preview pixel budget is **8,294,400** and also respects each reported GPU axis.
3. The same browser decoded downloaded PNGs after a fresh launch with the HTTPS content provider stopped. Desktop-layout previews **1200 × 676** and **472 × 836** produced **7680 × 4320** and **4320 × 7680** PNGs. Mobile-layout previews **390 × 220** and **390 × 694** produced **1920 × 1080** and **1080 × 1920** PNGs. Both layouts verified matching normalized model bounds, unchanged preview framing and **zero** offline provider/model requests. A simulated portrait encoder failure selected **2160 × 3840** and preserved the camera. The **33,177,600-pixel** still budget declines **7680 × 7680** and offers **3840 × 3840** on this browser. Device-reported limits and allocation/encoding outcomes can reduce the available size.

Local commands passed: `node --test test/capture-config.test.js` (5), `npm run check` (49), `npm run build`, `node tools/studio-smoke.cjs` (1920 × 1080 video and 3840 × 2160 PNG plus camera/DPI tests), and the production-fixture `node tools/appearance-smoke.cjs` on both layouts. The browser evidence uses synthetic geometry and software graphics.
The local equipped character restore also saved **1440 × 1920** PNGs in both layouts. The item-browser and material-effects fixture smokes passed on both layouts.

[Studio runtime](https://github.com/danskrthewhite/azeroth-character-studio/actions/runs/48261277800) passed all four video presets. [Appearance runtime](https://github.com/danskrthewhite/azeroth-character-studio/actions/runs/48261278099) and [independent feature checks](https://github.com/danskrthewhite/azeroth-character-studio/actions/runs/48261278287) passed. [Windows job 148155526471](https://github.com/danskrthewhite/azeroth-character-studio/actions/runs/48261278003/job/148155526471) passed the Electron entry point and packaged Windows executable. Both used Electron 39.8.10 / Chromium 142.0.7444.265 with an 8192 × 8192 viewport limit and 8192 px renderbuffer limit, captured offline at **1920 × 1080** and **1080 × 1920**, and made zero provider attempts. The captured preview sizes were **1008 × 567** and **334 × 591**. On the packaged executable the first frame after restart took **1386 ms** and the Blue switch took **250 ms**.
[Android job 148155526883](https://github.com/danskrthewhite/azeroth-character-studio/actions/runs/48261278003/job/148155526883) passed on the actual debug APK, SHA-256 `29a9b41e6d4ba1c3a32d8424ec2b182cffb81dce40f2a1627bbb7a9652fb83a0`. The API 34 emulator used WebView 113.0.5672.136 and a 349 × 672 CSS viewport at 1×. It reported an 8192 × 8192 viewport limit and 8192 px renderbuffer limit. It captured the native share-cache files at **1920 × 1080** and **1080 × 1920** from **320 × 180** and **311 × 552** composited previews, with unchanged framing and zero provider attempts. First frame after force-stop took **7583 ms** and the Blue switch took **1024 ms**. Packaged checks cover standard still sizes. The 8K results come from Chromium desktop with software graphics. Authentic dressed-character 8K and physical-device performance remain open.

The [handoff checks](https://github.com/danskrthewhite/azeroth-character-studio/actions/runs/48262248325) passed all five jobs. The separate [asset extraction run](https://github.com/danskrthewhite/azeroth-character-studio/actions/runs/48261277823) passed Human customization and Skyborne weapon verification. The [Skyborne hairstyle job](https://github.com/danskrthewhite/azeroth-character-studio/actions/runs/48261277823/job/148155526100) stopped at the native build check because it expected Forever `1.60.1.71309` and the provider reported `1.60.1.71346`. Hairstyle verification on the newer build remains open.

## Astra QA Verdict

PASS on implementation 4afe889, handoff 1319a0e. Reconciled later product-direction commits through 0861e29. Reviewed native and exported inventories, full-ancestry/rest-pose mapping, runner-local clip assembly, editor samples and exact reset. The report distinguishes absent native sequences from export omissions. Authentic job 147573771980 recorded donor mode for Retail EmoteDance 69/3 on High Order Skyborne Type 1: 254 tracks on 163 mapped joints, 395 native menu entries retained, visible motion, exact return to Stand 0/0 and passing weapon regression. Coverage is one of 11 donor-only exported sequences. For future builds read the reported mode: the smoke can record a blocked mapping without exercising a donor.

Verified all three authentic jobs in run 48093651172, independent and prototype implementation checks, and handoff checks 48095144834 and 48240243061. ASTRA reran 47 Node tests, eight Python probe tests, JS probe syntax and production build. Game assets were exercised in CI. Next sprint implements the offline close-up and photo targets in PROJECT.md.
