# Azeroth Character Studio

Private personal-use visual character studio for Android and desktop. No gameplay simulation, class selection, faction or level restrictions. Characters start in their default underwear; gear is optional.

## Dressing Room benchmark

Open in Character Studio. Pick a race and body, change a native feature, try an item in its slot and see each change on the character without a separate Load action. Pose the dressed character, save the look, reopen it with the same appearance and gear, and export a clean portrait or wallpaper.

Use the linked Wowhead look as a comparison case. Verify its actual choices and gear in the interactive viewer before using it as a visual baseline. [User’s Dressing Room reference](https://www.wowhead.com/dressing-room#fo80z0zJ89c8ox8hx8za8hz8zd8hF8zr8h48qv8Mbz8qe8MqJ8zf8uV8qR8Msp8qy8Mqs8qu8MaG8qA8MaD8qf8MaR8dW8MDj8dS8MDL8zYT8dLM8Mto808qp8MaH8qt8Mqh877GUZO87i)

Judge improvements by what the user can do: open installed content offline, switch looks responsively on desktop and Android, dress supported Retail and Forever characters, and control the camera, background and animation frame for capture. Record first-display and switching times on representative dressed models. Add later races, gear and native choices through cumulative content packs wherever the catalog supports them.

### Offline close-up and capture targets

With the character pack installed and the content host unreachable, the desktop and Android apps must support dressing, framing and local image export. Compare the same dressed pose before and after the camera changes.

- Improve live close-up sharpness on high-density displays. Preserve the detail in the installed textures and geometry. Record the viewport and actual rendering dimensions separately from the exported image dimensions.
- Extend the existing zoom, orbit and pan. From a full-body view, let the user fill the frame with a face, an eye or a weapon detail, then orbit around that detail and make small horizontal and vertical adjustments with mouse or touch. Check for near-plane clipping, jumping pivots and framing lost when switching an appearance on the same body. Reset must recover the full character.
- Target an optional 7,680-pixel long edge for still PNGs on capable devices, rendered directly at the selected dimensions. Verify the saved file dimensions, framing and detail with a dressed portrait and a landscape wallpaper. On constrained devices, offer supported sizes and keep the current framing.

## Requirements

- Automatically load authentic models and textures, without user-side manual imports.
- All available playable races and body forms, including Haranir, plus Taunka and Forever Skyborne Elves where supported by verified client data.
- Label standard playable bodies Male and Female, retaining native model IDs. Use distinct form labels for creature, spirit, dragon and other special forms when appropriate.
- Expose Death Knight and Demon Hunter visual customization variants, not gameplay classes.
- Preserve authentic animated eye textures, emissive materials, blend modes and particles where the client supplies them. Material-effect playback must be independently pausable and seekable, with a freeze-all option for photography. Static glow alone is not acceptance of animated effects.
- Discover real customization choices and animation sequences from each model. Include idle, dance, flirt, other emotes, attacks and casting where available.
- Equip visual armor and weapons without gameplay restrictions. Respect only technical mesh and attachment compatibility.
- Filter and sort equipment by expansion, original year, patch where known, item level, required level, armor material, slot, weapon subtype, handedness, quality and name/ID. Do not invent missing metadata.
- Weapon poses: drawn, sheathed, back, waist, resting and hidden, where supported.
- Scene studio: black, white, custom colors, original backdrops, permitted environmental images and eventually 3D scenes.
- FHD, portrait FHD, QHD, 4K, transparent PNG and grayscale; pose freezing and camera controls.
- Lightweight on-demand downloads, caching and saved characters/outfits.

## Milestones

- [x] Android and Windows prototype compilation verified (v0.2.0)
- [x] Race catalog and basic automatic loading contract
- [ ] Authentic asset extraction and provider integration
- [ ] Full game-native customization and animations
- [ ] Studio presets and grayscale runtime validation (v0.2.1 code)
- [ ] Item database and actual equipment renderer (metadata helpers only in v0.2.1)
- [ ] Weapon attachment renderer and saved outfits
- [ ] End-to-end and physical device testing

No proprietary game assets are bundled or published without permission. Review upstream licenses and game asset rights. A successful build does not mean the requested character content is available.

## Development order and quality targets

1. Completeness: acquire and validate every supported race/body/form, customization, animation, equipment appearance, weapon, and native effect. Track unsupported or unavailable data explicitly.
2. Visual fidelity: preserve highest available original game texture resolution and geometry, native material/alpha/emissive effects, and Full HD (1920x1080), QHD and 4K screenshot output. Do not upscale lower-resolution source textures and call them native HD. Verify dimensions, material correctness and export quality.
3. Performance: target near-instant default cached character display and responsive customization on Android and desktop. Measure cold download, warm cache, decode, GPU upload, first visible frame, and memory separately. Prefer shared geometry/textures, lazy animation loading and lossless optimization before considering optional lower-quality settings. Network-dependent first loads cannot be guaranteed instant.

The 512 MiB model container safety ceiling supports full-quality integration testing; actual device memory availability must be measured, and the ceiling is not a performance target.
