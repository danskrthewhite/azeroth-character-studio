# Character asset integration

The app starts with a built-in race catalog. A race is only marked available if an asset manifest provides at least one valid body and appearance. The default manifest is intentionally empty: no proprietary models are bundled, and no unverified download URL is advertised.

## Provider contract (v1)

Publish permitted, self-contained GLB files with textures and animations. Host them on the app origin or an HTTPS origin that allows the app to fetch them. Provide a JSON manifest at public/assets/manifest.json:

```json
{
  "version": 1,
  "races": [
    {
      "id": "retail:human",
      "name": "Human",
      "source": "retail",
      "bodies": [
        {
          "id": "body1",
          "name": "Body 1",
          "appearances": [
            {"id": "default", "name": "Default", "url": "human-body1.glb"}
          ]
        }
      ]
    }
  ]
}
```

This example is illustrative, not a supplied asset. Relative URLs resolve against the manifest URL. Use versioned paths when model contents change. Source-specific IDs avoid Retail/Forever/NPC conflicts. Body and appearance counts are not invented.

The next milestone is a real provider based on permitted game-data extraction and customization metadata (e.g. wow.export). Its desktop/Node architecture requires adaptation or an external build-time conversion pipeline. Do not copy proprietary Wowhead scripts, bypass access controls or distribute Blizzard or other copyrighted game assets without permission.

This contract supports exported appearances, not arbitrary combinations of hairstyle, skin and geometry yet. A future renderer must interpret actual game customization rules.
