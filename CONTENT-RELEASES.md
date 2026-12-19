# Character content releases

Release new races, NPC models, and appearance options through the character catalog. Once a user connects the catalog, content releases use the same manifest URL. App releases are needed when a request adds behavior or data that the current viewer cannot represent.

## From request to content pack

1. Define the scope. Record the game source and client build, the requested family, race or region, and whether the request covers fixed variants or editable choices. Use the current project's source configuration when the request leaves it open, and state that assumption in the release notes.
2. Verify the source records and export the corresponding models. Track the stable source IDs, the displays they reference and the verified customization choices, if any. Record missing, failed, and unverified entries so that coverage can be checked later.
3. Add a pack or update the pack that owns the existing entry. Keep IDs stable across releases. Use separate model entries for distinct forms and separate appearances for visible variants of one model. Multiple entries can reference the same GLB when they share an identical asset. Pack format and assembly command are in [ASSETS.md](ASSETS.md).
4. Assemble the new catalog from **all** supported packs, including the updated ones. Check the new entries against the previous catalog for accidental removals or ID changes. Open representative models and variants in the studio, check their textures and animations where exported, and confirm any native customization changes are visible.
5. Record a dated catalog revision and release notes with additions, scope, coverage, known gaps, and any intentional removals. Keep the previous manifest for rollback. Upload the referenced models to the authorized host before switching the stable manifest URL to the new catalog. Keep models referenced by retained releases available so the previous manifest can be restored.

## Examples

| Request | Scope and coverage |
| --- | --- |
| Add Northrend dryads | Identify the dryad creature displays for Northrend in the chosen source. Add the verified models and fixed appearances. Expose customization only where the source provides editable choices. |
| Add all tameable hunter pets | Define “all” against the chosen client build and game source. Identify tameable creature records and their pet families from verified game data. Several creatures can share one display, so track creature count and unique display count separately. Preview the verified models as NPC appearances, retain family and creature IDs in the source inventory, and list any missing displays or uncertain tameability. Claim full coverage only when every in-scope record is accounted for. |

For a broad request, release verified families in batches. Each release carries forward the existing catalog and states how much of the request it covers. NPC Studio can browse and search the fixed appearances in those packs and use their exported animation clips. Dedicated gameplay eligibility displays would require separate app support.
