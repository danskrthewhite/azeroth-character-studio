# Development workstreams and integration gates

Current baseline: 26/26 Retail playable races and both Forever Skyborne faction entries verified in extraction/render smoke tests; 60 character entries including shared models and special forms. These are test assets, not a released content library.

## Independent workstreams
| Track | Scope | Independent acceptance | Integration dependency |
|---|---|---|---|
| A customization | Native option/choice metadata, compatibility, selection state | Schema and dependency tests; no fabricated choices | E for model/texture delivery; native variant renderer |
| B equipment | Native item metadata, display IDs, filters, slot/weapon compatibility | Fixture-based catalog/filter tests | E + A base character; attachment and geoset renderer |
| C studio | Pan/zoom/rotation, screenshots, showcase video | Synthetic GLB browser tests; resolution and recording validation | None for component tests; E for authentic model tests |
| D library | Named outfit and character presets, versioned storage | Persistence and migration tests | A/B selection contracts for visual restoration |
| E assets | Verified manifest, digest, deduplication, cache, permitted source | Mock network/cache and integrity tests | Authorized source for real-world delivery |
| F effects | Native material, eye animation and particle timeline contracts | Synthetic effect clock and shader tests | E for authentic data; A for class-specific visual variants |

## Dependency order
1. Establish A, B and E data contracts in parallel; C and D can be developed/tested immediately; F timeline can be developed independently.
2. Connect verified native customization data and base geometry with E; preserve native resolution, no fallback substitutions.
3. Attach equipment using B metadata and A character geometry/bones, with E delivering assets.
4. Integrate F effects on verified native geometry/materials; synchronize freeze-all and independent playback.
5. Connect D saved presets to A/B stable IDs, restore validated selections, then C showcase exports from the actual dressed character.
6. Measure cold/warm loads, memory and first frame on Android and desktop. Optimize only after fidelity/coverage gates.

## Branch policy
- Use feature branches for independent changes; keep main stable. Prefer small scoped PRs with a passing targeted test and shared build before merging.
- Feature checks run on branch pushes and PRs. Test synthetic fixtures without external content first; native extraction jobs are separately gated and must not run for unrelated UI changes.
- A feature may be implemented, component-tested, integration-tested or device-verified. A passing build alone is not functional verification.
- Do not silently downgrade geometry, textures, animation or effects. Do not commit proprietary assets without permission.
- Work can be dispatched to independent CI jobs concurrently; development edits occur during active sessions, not unattended.
