# Development guide

Version 0.1.1 is an imported GLB viewer, not yet a WoW customization engine.

## Architecture

- src/main.js: UI events and application state.
- src/scene.js: WebGL renderer, orbit camera, lighting, resource disposal.
- src/animation.js: model animation mixer, playback, looping and timeline.
- src/export.js: offscreen PNG rendering and platform-specific output.
- src/settings.js: preference persistence.
- desktop.cjs: sandboxed Electron shell.
- capacitor.config.json: Android wrapper settings.
- .github/workflows/build.yml: Android debug APK and Windows portable packaging.

## Local development

Use Node.js 22. Run npm install, npm run check, npm run dev.
Run npm run build before npm run desktop. Windows packaging uses npm run package:windows.
For Android, install JDK 21 and the required Android SDK packages, build web assets, run npx cap add android (first time only), and build with the Gradle wrapper.

## Validation

CI syntax checks are not runtime tests. Manual checks should import a legally obtained animated GLB, swap models, rotate and zoom, scrub and loop animation, export PNG at 1920x1080 and 1080x1920, check transparency, share on Android, and restore settings after restart. Check QHD/4K only on supported GPUs.

## Asset policy

No game models are bundled. Do not redistribute proprietary game assets without permission. The next milestone is data-driven race and customization loading; see PROJECT.md.
