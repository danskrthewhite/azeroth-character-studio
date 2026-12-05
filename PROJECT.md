# Azeroth Character Studio

Private personal-use visual character studio for Android and desktop. No gameplay simulation, class selection, faction or level restrictions. Characters start in their default underwear; gear is optional.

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
