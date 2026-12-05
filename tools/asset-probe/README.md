# Asset extraction compatibility

This experimental workflow runs wow.export 0.2.21 (pinned official archive and SHA-256) with wowexport-batch at ea6f768984ee062ca3a5c8cbb0d0fb7a80e6a6fc. The batch adapter documents compatibility with 0.2.19 only; 0.2.21 is not yet verified. It uses a virtual display and EU Retail CDN. No credentials or game installation are required for the attempted public CDN read.

The first job targets Taunka'le Brave, NPC 51794 (https://www.wowhead.com/npc=51794/taunkale-brave). It requests GLB export with equipment disabled where supported. The actual model, underwear state and available customization choices still require visual verification; some NPC clothing may be baked into the model. A successful export is not evidence that all Taunka choices or player character creation work.

The workflow produces diagnostic metadata only (mesh, skin, animation and image counts). It does not publish game assets. A later permitted asset provider must support actual game customization tables and rendering, not just fixed NPC appearances. Do not rely on the removed Remote Control Protocol. Upstream: https://github.com/Kruithne/wow.export and https://github.com/Ravgus/wowexport-batch.
