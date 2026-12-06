# Architecture and operating rules

- Node 22 in CI. JavaScript ES modules, Vite 7 and Three.js 0.180. Electron 39 loads dist/index.html via file URL with renderer isolation. Capacitor 7 wraps dist/ for Android. Android packaging uses JDK 21.
- index.html and src/main.js wire the UI. src/scene.js, animation.js and export.js own rendering, playback and capture. Other src/ modules cover catalog delivery, appearance resolution, equipment, local presets and effects.
- public/assets/ contains character, equipment and item-source manifests. tools/ assembles packs and runs browser smoke tests. tools/asset-probe/ inspects and exercises exports. test/ contains Node tests. .github/workflows/ handles CI, extraction probes and packaging.
- Vite dev uses port 5173 (npm run dev binds all interfaces). Browser verification uses preview on loopback port 4173. Electron uses local files. No application server or database is required. Optional HTTPS content host must support CORS. Browser CacheStorage holds downloaded content and localStorage holds preferences and libraries.
- Required application .env variables: none. Optional fixture/test/probe variables include ACS_ITEM_FIXTURE, ACS_EFFECT_FIXTURE, ACS_VIDEO_RES, ACS_CODEC, ACS_RACE_BATCH and ACS_BODY.
- Use feature branches and scoped commits. Run npm run check and npm run build for app changes. Run fixture generators in a disposable checkout because they replace bundled manifests. Verify the pushed revision and its CI results.
- Never commit credentials, private keys or unauthorized game exports. Keep native IDs source-scoped, preserve original fidelity, and distinguish synthetic, authentic and physical-device verification. For releases see ASSETS.md and CONTENT-RELEASES.md.
