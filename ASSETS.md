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

## Animated material textures

An appearance can include an `effects` object alongside its GLB URL. Use it when the provider has exported the original texture frames into an atlas and knows their timing and UV transforms.

```json
{
  "duration": 2,
  "tracks": [
    {
      "material": 0,
      "texture": "emissive",
      "frames": [
        {"time": 0, "offset": [0, 0], "scale": [0.5, 1]},
        {"time": 1, "offset": [0.5, 0], "scale": [0.5, 1]}
      ]
    }
  ]
}
```

`material` is the zero-based GLB material index. `texture` selects an existing `baseColor` or `emissive` texture. Each material and texture pair can appear once. All tracks loop over the same `duration` in seconds. Each track starts at zero and switches frames at strictly increasing times below `duration`. The frame scales and offsets the UVs after the GLB texture transform. Scrubbing to the end shows the last frame.

## Adding races, NPC families, and model variants

Use one or more content packs to update the character catalog independently of the app. A pack is a version 1 character manifest with local GLB paths relative to that pack, or URLs for models already on an authorized HTTPS host. Keep one owner for each race or NPC family ID across packs. Update the pack that owns the entry when adding a model, appearance or choice to it.

For a request such as Northrend dryads, first identify the relevant creature displays in the available client data and collect their verified exports. Give the family a stable project ID and set `group` to `NPC`. Use `bodies` for distinct models and `appearances` for each model’s fixed variants. Omit `customization` for fixed models. When the source provides editable options, add their native IDs, defaults, and exported choice combinations to that model using the existing customization schema. The same editor can display newly defined choices without app changes.

Open **NPC Studio** to browse the fixed appearances in NPC packs, including pet packs. The model list supports search and previous/next navigation. Each export’s animation clips and the shared photo tools are available in this workspace. The playable character editor remains the startup workspace.

Assemble packs with Node.js 22 or later. This checks catalog structure, rejects duplicate IDs, validates local GLB containers, and writes hashed model files alongside the combined manifest.

```sh
npm run catalog:assemble -- ./content-release ./packs/existing/pack.json ./packs/new-family/pack.json
```

Serve the output from an authorized HTTPS host with CORS enabled for the app. Publish `models/` before replacing `manifest.json`. In the studio, open **Character catalog**, enter the manifest URL, and select **Load catalog**. The app remembers the URL and checks it on launch. Later content additions use the same URL. Use **Load catalog** again to refresh while the app is open. If the catalog is unreachable, the app can use the last valid copy where local browser storage is available. The character listing and the GLBs have separate caches.

For coverage, verification, release notes, and rollback, follow [CONTENT-RELEASES.md](CONTENT-RELEASES.md).

## Shared equipment attachments

In the v1 equipment asset manifest, an attachment entry can declare an optional
`compatibleBodies` array of recipient body keys. Use the same `<race.id>:<body.id>`
format as the entry's `body`. Each recipient reuses the attachment GLB, named
nodes and pose transforms for the same slot and exact item reference (source,
item, appearance, display and modifier). An explicit entry for the recipient wins.
When multiple entries claim the same recipient, slot and exact reference,
the attachment stays unavailable unless a direct entry resolves it.

Before publishing, verify the named nodes and transforms on each recipient with
authorized exports. Check rigid armor fit for clipping, scale and orientation
through supported animations. For weapons, verify fit and movement in every
declared pose, including transitions between drawn and sheathed. Use a direct
recipient mapping when any transform or attachment node needs to differ.

For one rigid armor GLB worn twice, a v1 non-weapon entry can supply a
two-element array instead of a single transform **only** at `poses.default`.
Example synthetic entry (include the actual GLB SHA-256 for offline installation):

```json
{"body":"fixture:amber:a","slot":"shoulders",
 "item":{"source":"retail","itemId":101,"appearanceId":701},
 "url":"fixture-pads.glb","poses":{"default":[
   {"node":"pad-left","translation":[0,0.02,0]},
   {"node":"pad-right","rotation":[0,0,1,0],"scale":[1,1,1]}
 ]}}
```

These example IDs are synthetic. Each distinct node must resolve exactly once
on the selected body or neither instance renders. Both use the same verified
bytes and count as one slot for visibility, repair and installation. The same
exact-body and inheritance rules apply. Single transforms remain valid;
weapon poses remain single. For asymmetric rigid pieces, add an exact, case-sensitive `part` selector to
**both** transforms in the same GLB, for example:

```json
{"default":[{"node":"pad-left","part":"LeftCap"},{"node":"pad-right","part":"RightCap"}]}
```

Each name must resolve once to a disjoint, mesh-bearing rigid subtree. The
selected root's local transform and its descendants are preserved under the
mount; author each root relative to that mount, not a shared ancestor. Missing,
nested, ambiguous or skinned parts fail the entire slot. Omit both selectors
to repeat the whole rigid GLB. Use separate compatible catalogs for older
readers that do not understand selectors or pairs.

### Exact-body skinned garment (v1)

For a non-weapon entry with an exact body, item, URL and required SHA-256,
replace `poses` with this binding. Omit `compatibleBodies` entirely. Example
fragment (original synthetic names):

```json
{"binding":{"space":"model","joints":[
  {"joint":"ClothBase","bone":"TorsoBase"},
  {"joint":"ClothTop","bone":"TorsoTop"}
]}}
```

Supply one skinned mesh in shared model space (identity bind and mesh transform).
List every garment joint once and map to distinct, uniquely named character
bones, case sensitive. Use matching inverse binds in the body skin and garment,
not offsets derived from a live pose. Author four valid indices and finite,
nonnegative weights summing to one per vertex. No retargeting or rigid fallback.
Catalog mapping is not proof of fit: coverage and rest agreement are checked
on load. The installed look keeps this binding and one digest. Serve rigid-only
catalogs to older readers.

### Reversible coverage (v1)

Optional `"covers":["TorsoPatch","SleeveInset"]` on an exact-body armor
entry (rigid or skinned) names original body meshes, not garment parts.
Omit `compatibleBodies`. Use a nonempty array of distinct, case-sensitive
authored names. Every target must uniquely identify a separate leaf mesh,
never the character root, a bone, a group or a mount. Keep an uncovered
body mesh visible. Invalid targets fail the slot together. Only successfully
displayed gear contributes to the union; hiding or removing the last owner
restores prior visibility. Omit the field for legacy behavior. This requires
separately authored regions, not automatic clipping correction.

Coverage requires at least one drawable triangle per armor instance and
at least one remaining drawable body mesh. Hidden ancestors, unusable
material groups, empty draw ranges, invisible materials, transparent zero
opacity and disabled color writes cannot authorize hiding skin. An unsafe
slot reports an attachment error and contributes no coverage. This is a
structural check, not pixel visibility: it cannot infer texture alpha,
shader discard, occlusion, camera framing or arbitrary clipping.

## Equipment acquisition

A v1 item catalog can include an optional `acquisition` array on each
appearance. Each value describes a provider-verified origin for that exact
appearance. The supported values are `bazaar` and `trading-post`.

```json
{"appearanceId":101,"displayId":201,"modifierId":1,"acquisition":["bazaar","trading-post"]}
```

Omit the field for unknown provenance. A null value or empty array also means
unknown. Use only confirmed origins for each variant. Keep the original game
source and item, appearance, display and modifier IDs in outfit references.
Origin metadata records where an appearance has been offered. Monthly rotations,
current availability and reward requirements need separate provider evidence.

## Hosted equipment catalog

In Equipment, open **Equipment catalog** and enter an HTTPS catalog URL. The
app's own HTTP origin is also supported for local preview. The hosted document
uses the equipment sections of the v1 provider bootstrap contract.

```json
{
  "version": 1,
  "revision": "release-1",
  "items": {"version": 1, "sources": [{"source": "retail", "url": "retail.json"}]},
  "equipment": {"version": 1, "entries": []}
}
```

Include the full item-source index and attachment manifest for each revision.
Relative catalog and attachment URLs resolve against the hosted document, and
relative icon URLs resolve against their item source. Cross-origin hosts must
permit the app through CORS. Use authorized assets and publish the referenced
files before publishing the catalog. For digest-pinned attachments, publish
the new digest whenever the bytes change.

**Load or refresh** validates both indexes before applying either. Item
catalogs load when opened. A failed refresh keeps the active catalog and
outfit. **Use bundled catalog** restores the shipped indexes. The app remembers
the last successful URL where local storage is available and fetches it at
startup, with bundled indexes available if that fetch fails. Equipment and
character catalogs can be configured independently.

## Authentic playable customization probe

Run **Asset extraction compatibility** on `feature/character-content-packs`
to check Retail Human Type 1, both bodies of Retail Blood Elf, Draenei,
Lightforged Draenei, Night Elf, Nightborne, Orc, Undead, Dwarf and Gnome, and Forever High Order
Skyborne Type 1. Pushes that change the probe also run the matrix.
Each case declares its catalog key, product, native race and body type. The
pinned exporter checks those identities and records its source build, selected
native body ID and full native selections. A case can also pin the native body ID.

Human verifies Skin Color, Hair Style and both selection orders. The workflow's
`single_option` input limits the Human case to Skin Color. Skyborne verifies
Swept and Falcon alongside the Flipped default from active Forever records. The shared assembler
builds a temporary v1 catalog and checks distinct SHA-256 digests. The editor
checks source-scoped identity, alternate pixels and exact default pixels on reset.
An incompatible choice is reported as unavailable. Only a verified native option
list with no alternates can establish a fixed appearance.

For another verified alternative of the same option and build, append its native
choice ID to the Skyborne matrix pack's `nativeChoices.additional` array:

```json
{"build":"1.60.1.71542","optionId":9022,"defaultChoice":60817,"primary":60818,"additional":[60819],"labels":{"60817":"Flipped","60818":"Swept","60819":"Falcon"}}
```

The first alternate keeps `variant-1`. Additional IDs use
`choice-<optionId>-<choiceId>`, so reordering them preserves the catalog keys.
The exact-choice probe rejects a different source build, unknown choices,
duplicates and the active default.

Keep the generated GLBs, temporary catalog and rendered images in the isolated
runner. Only diagnostic metadata and test results are uploaded.

### Retail Blood Elf verified coverage

Retail `wow` build `12.1.7.71423` verified native race 10. The asset probe's
`blood-elf` job exports both bodies in one runner session and assembles one
`retail:blood-elf` entry with separate Male and Female body records. It verifies
one source build and the digest and source-relative path of all four GLBs.
[Combined pack assembly](https://github.com/danskrthewhite/azeroth-character-studio/actions/runs/49073942578/job/150953573556)

| Body | Native body | Hair Style option | Default | Verified alternate |
| --- | ---: | ---: | --- | --- |
| Male / Type 1 | 19 | 112 | Flipped 1649 | Swept 1650 |
| Female / Type 2 | 20 | 121 | Ponytail 1781 | Parted Long 1782 |

Both bodies produced distinct GLB digests and visibly distinct frames. Each
restored exact default pixels in two fresh editor loads. The other 19 Male
and 23 Female Hair Style choices are listed by the client and remain
unexported in this pack. Other native combinations, Blood Elf equipment, and
physical-device performance remain open. The probe packs and rendered images
stay on the isolated runner. Shipped manifests require an authorized content
provider, and offline installation still covers one selected body at a time.

On the hosted Ubuntu 24.04 Chromium runner with SwiftShader and a 1200 × 800
viewport, the same page restored the two alternate looks in the order below.
Times run from the Restore character click to the settled displayed frame
after restore. All four restores matched the saved pose and alternate pixels
at the same camera framing, restored exact default pixels after a native reset,
and issued zero warm GLB requests.
[Authentic same-session check](https://github.com/danskrthewhite/azeroth-character-studio/actions/runs/49075673827/job/150959023616)

| Restore order | 1 | 2 | 3 | 4 |
| --- | ---: | ---: | ---: | ---: |
| Body | Male | Female | Male | Female |
| Warm elapsed | 5,041 ms | 4,721 ms | 5,143 ms | 4,707 ms |

### Verified Draenei, Lightforged Draenei, Night Elf and Nightborne coverage

The four jobs passed on Retail `12.1.7.71423`. Each runner assembled one race entry with four GLBs, verified each default and alternate against its full native selection and checked distinct SHA-256 digests per body and digest-addressed model paths. All eight bodies passed visible changes, playback and freeze, and exact resets in two fresh editor loads. All 16 same-session restores matched the saved native selection, pose, alternate pixels and default reset pixels at matched framing with zero warm GLB requests. Native records, digests and raw camera position and target vectors are in the job logs and reports. [Draenei](https://github.com/danskrthewhite/azeroth-character-studio/actions/runs/49078594781/job/150968235504) · [Lightforged Draenei](https://github.com/danskrthewhite/azeroth-character-studio/actions/runs/49078594781/job/150968235574) · [Night Elf](https://github.com/danskrthewhite/azeroth-character-studio/actions/runs/49078594781/job/150968235527) · [Nightborne](https://github.com/danskrthewhite/azeroth-character-studio/actions/runs/49078594781/job/150968235364)

| Race (ID) | Body (ID) | Hair Style option | Default | Verified alternate | Other choices unexported |
| --- | --- | ---: | --- | --- | ---: |
| Draenei (11) | Male (21) | 130 | Long 1910 | Foxtail 1911 | 21 |
| Draenei (11) | Female (22) | 135 | Straight 1983 | Flipped 1984 | 22 |
| Lightforged Draenei (30) | Male (59) | 271 | Swooping Tail 2925 | Long Tail 2926 | 11 |
| Lightforged Draenei (30) | Female (60) | 278 | Elegant 2970 | Bouffant 2971 | 11 |
| Night Elf (4) | Male (7) | 42 | Mane 737 | Topknot 738 | 15 |
| Night Elf (4) | Female (8) | 51 | Long 843 | Loose Tail 844 | 18 |
| Nightborne (27) | Male (53) | 235 | Bald 2699 | Patrician 2700 | 14 |
| Nightborne (27) | Female (54) | 241 | Highborn 2734 | Vogue 2735 | 14 |

The hosted runs used Ubuntu 24.04, headless Chromium and SwiftShader at a 1200 × 800 viewport. Each race restored Male → Female → Male → Female. Time covers the restore click through the settled editor frame. Camera movement is the Euclidean distance in scene units from the live editor position and target before restore to their values after restore. Pixel comparisons use a fixed baseline camera for each appearance.

| Race | Warm restores (ms) | Camera position movement | Orbit target movement |
| --- | --- | --- | --- |
| Draenei | 3,891 / 3,886 / 3,893 / 3,891 | 0.745 / 0.669 / 0.669 / 0.669 | 0.478 / 0.399 / 0.399 / 0.399 |
| Lightforged Draenei | 3,327 / 3,322 / 3,410 / 3,310 | 0.722 / 0.614 / 0.614 / 0.614 | 0.475 / 0.391 / 0.391 / 0.391 |
| Night Elf | 3,160 / 3,543 / 3,160 / 3,522 | 0.685 / 0.685 / 0.685 / 0.685 | 0.178 / 0.178 / 0.178 / 0.178 |
| Nightborne | 3,093 / 3,691 / 3,111 / 3,576 | 0.592 / 0.592 / 0.592 / 0.592 | 0.178 / 0.178 / 0.178 / 0.178 |

| Race | Male saved clip and time | Female saved clip and time |
| --- | --- | --- |
| Draenei | Attack2HL (ID 19 variation 0) at 0.250 s | ChannelCastDirected (ID 124 variation 0) at 0.250 s |
| Lightforged Draenei | Attack2HL (ID 19 variation 0) at 0.250 s | ChannelCastDirected (ID 124 variation 0) at 0.250 s |
| Night Elf | Walk (ID 4 variation 0) at 0.250 s | HandsClosed (ID 15 variation 0) at 0.009 s |
| Nightborne | Walk (ID 4 variation 0) at 0.250 s | HandsClosed (ID 15 variation 0) at 0.009 s |

### Saved look performance and camera recall

An explicit restore reads and verifies the GLB even on a decoded hit. Missing or corrupt data still follows the installed-only or normal fetch policy. One detached scene and its clips can move back into the editor on a matching SHA-256. The old mixer is stopped and uncached, gear is removed and the replacement gets a new mixer and outfit bindings. The parser is discarded. External dependencies, animated material timelines, unsigned appearances and GLBs above 128 MiB use ordinary decoding. A third digest evicts the idle entry. Backgrounding or clearing the preview also releases it.

The idle admission estimate counts typed array storage, geometry uploads, track and node allowances and 10 bytes per texture pixel. Its ceiling is 192 MiB, halved for reported device memory between 2 and 4 GiB. At 2 GiB or below, or above 70% of a reported JS heap limit, new admissions stop. Unsupported memory APIs leave the static ceiling in force. This bounds the number and estimated size of idle scenes. It cannot cap process RSS, transient parse allocations or actual driver memory.

New presets store camera position, orbit target and full-body fit distance. Their separation gives zoom. Explicit recall stops spin, clears inertia and restores the current viewport's vertical framing. Changing aspect can crop the sides. Missing or invalid camera data falls back to the existing body framing rules. Reset still fits the current model.

#### Paired benchmark

Both modes ran in separate fresh Chromium contexts within each race's Ubuntu 24.04 job at 1200 × 800, using identical exports, selected clips and two panned, orbited close-ups. The probe disables decoded reuse for the eager control. Both use the same camera code. The first display starts at model load. Restore times start at the click and end after two animation frames. The first pair populates decoded state. Medians and maxima use the next three alternating Male/Female pairs. Each mode also checks the live editor against the saved frame, then checks native defaults separately. The five packs are unequipped. Gear timings below use separate dressed runs.

Initial profiling on [43bdeae](https://github.com/danskrthewhite/azeroth-character-studio/actions/runs/49100098809) identified parsing as the largest phase. Median parse / total was 1,653 / 3,444.5 ms on Draenei and 1,648.5 / 3,146.5 ms on Blood Elf. Maximum saved-view position / focus error was 0.430 / 0.369 and 0.737 / 0.407 scene units respectively. Reusing the last decoded scene avoids re-parsing without the earlier deferred parser's retained document and buffers (+95.1 MiB on Skyborne).

| Race | Eager median ms | Reuse median ms | Reduction | Eager worst ms | Reuse worst ms | Extra heap + backing MiB |
| --- | --- | --- | --- | --- | --- | --- |
| Draenei | 2270 | 584 | 74.3% | 2417 | 668 | 61.62 |
| Blood Elf | 3741 | 948.5 | 74.6% | 3790 | 991 | 79.81 |

| Race and mode | First ms | First cached M / F ms | Repeated M / F × 3 ms | Median ms | Worst ms | Setup / warm GLB requests |
| --- | --- | --- | --- | --- | --- | --- |
| Draenei Eager | 3177 | 2279 / 2377 | 2168 / 2333 / 2207 / 2417 / 2189 / 2338 | 2270 | 2417 | 6 / 0 |
| Draenei Reuse | 3143 | 2265 / 2333 | 580 / 665 / 584 / 668 / 584 / 539 | 584 | 668 | 6 / 0 |
| Blood Elf Eager | 5098 | 3787 / 3797 | 3744 / 3738 / 3744 / 3537 / 3790 / 3735 | 3741 | 3790 | 6 / 0 |
| Blood Elf Reuse | 5165 | 3906 / 3772 | 910 / 958 / 971 / 939 / 843 / 991 | 948.5 | 991 | 6 / 0 |

| Median ms | Input | Cache + SHA | Parse or take | Scene + pose | Presentation |
| --- | --- | --- | --- | --- | --- |
| Draenei Eager | 0 | 543.5 | 1284.5 | 11.5 | 418 |
| Draenei Reuse | 0 | 563.5 | 0 | 9.5 | 12 |
| Blood Elf Eager | 0 | 920.5 | 2240 | 11.5 | 567 |
| Blood Elf Reuse | 0 | 913.5 | 0 | 12.5 | 14.5 |

Phase medians are independent and rounded to the resolution of the probe. A zero parse median means a sub-millisecond transfer. Reading and hashing now dominate repeats. First displays and the first cached pair still decode. The [earlier paired run](https://github.com/danskrthewhite/azeroth-character-studio/actions/runs/49101470215) measured 3,759.5 → 838.5 ms Draenei and 3,258.5 → 708 ms Blood Elf before camera recall. Compare modes within a job because hosted CPU and software rendering vary.

| After each pair | Heap MiB | Backing MiB | Geometries / textures / programs | Peak idle estimate MiB |
| --- | --- | --- | --- | --- |
| Draenei Eager | 27.07 / 27.24 / 27.37 / 27.39 | 36.77 / 36.77 / 36.77 / 36.77 | 18/6/1 | 0 |
| Draenei Reuse | 50.04 / 50.13 / 50.16 / 50.2 | 75.58 / 75.58 / 75.58 / 75.58 | 35/13/1 | 107.98 |
| Blood Elf Eager | 35.11 / 35.18 / 35.23 / 35.28 | 48.7 / 48.7 / 48.7 / 48.7 | 17/5/1 | 0 |
| Blood Elf Reuse | 64.39 / 64.37 / 64.39 / 64.5 | 99.29 / 99.29 / 99.29 / 99.29 | 34/10/1 | 125.71 |

Chromium CDP collected garbage after every pair. Extra retained storage compares final heap plus backing storage between modes. Renderer counts and backing storage stayed stable across the four pairs. These short runs do not establish long-session or physical-device limits.

#### Live camera checks on Retail 12.1.7.71423

| Race | Native body · option→choice M / F | Exact restores | Max eye / target / distance error | Repeat hits | Warm GLBs |
| --- | --- | --- | --- | --- | --- |
| Draenei | 21 · 130→1911 / 22 · 135→1984 | 8 | 0 / 0 / 0 | 6 | 0 |
| Blood Elf | 19 · 112→1650 / 20 · 121→1782 | 8 | 0 / 0 / 0 | 6 | 0 |
| Lightforged Draenei | 59 · 271→2926 / 60 · 278→2971 | 4 | 0 / 0 / 0 | 2 | 0 |
| Night Elf | 7 · 42→738 / 8 · 51→844 | 4 | 0 / 0 / 0 | 2 | 0 |
| Nightborne | 53 · 235→2700 / 54 · 241→2735 | 4 | 0 / 0 / 0 | 2 | 0 |

The probe compares each live frame to its own saved pixels before any fixed-camera checks. All 28 candidate restores matched exact choices, clip, time and framing. Both native defaults matched on every race. The two reference packs also matched between eager and reuse modes, recovered full-body pixels on reset, and retained focus and distance at 960 × 750 with identical pixels after returning to 1200 × 800. Both passed delayed cancellation and failed-load tests.

#### Offline restart and photo checks

Each row measures a fresh restart with both providers stopped, a switch to the saved appearance in the restarted session, then a separate saved restore through gear readiness and two animation frames. These are single samples. The browser fixture repaired two visible slots. Packaged tests restored a hidden main hand and checked it shown as well. Every row had zero offline character, equipment and GLB requests and matched the pre-restart shown and hidden frames without resetting the camera. All decoded both 1920 × 1080 PNGs and verified a visible difference. Browser runs additionally compared the shown PNG byte for byte with the online export. Native tests used WebGL frame digests and decoded exports.

| Runtime and fixture | Restart ms | Switch ms | Saved + gear ms | Max camera component error |
| --- | --- | --- | --- | --- |
| Chromium Linux synthetic repair | 375 | 161 | 126 | 0 |
| Packaged Windows Electron 39.8.10 synthetic | 1,120 | 330 | 143 | 0 |
| Android API 34 x86_64 emulator WebView 113 synthetic | 6,044 | 1,087 | 686 | 0 |
| Chromium Linux authentic Skyborne Swept | 3,414 | 3,087 | 3,219 | 0 |

Skyborne restored Walk ID 4 at 0.4 s, item 190093 appearance 69614, drawn with main hand hidden. The alternate shown export differed in 3,272 sampled color channels. The two-slot repair case remains synthetic. No physical device or authentic packaged performance measurement was made.

[Authentic matrix](https://github.com/danskrthewhite/azeroth-character-studio/actions/runs/49101884674) 8/8 on `fa46ee0e79ce785954b311e731568433d07d75a1` including [Draenei](https://github.com/danskrthewhite/azeroth-character-studio/actions/runs/49101884674/job/151041663521), [Blood Elf](https://github.com/danskrthewhite/azeroth-character-studio/actions/runs/49101884674/job/151041663188), [Lightforged Draenei](https://github.com/danskrthewhite/azeroth-character-studio/actions/runs/49101884674/job/151041663410), [Night Elf](https://github.com/danskrthewhite/azeroth-character-studio/actions/runs/49101884674/job/151041663414), [Nightborne](https://github.com/danskrthewhite/azeroth-character-studio/actions/runs/49101884674/job/151041663405), [Human](https://github.com/danskrthewhite/azeroth-character-studio/actions/runs/49101884674/job/151041663452), [Skyborne hair](https://github.com/danskrthewhite/azeroth-character-studio/actions/runs/49101884674/job/151041663385), [Skyborne gear](https://github.com/danskrthewhite/azeroth-character-studio/actions/runs/49101884674/job/151041663447). [Independent checks](https://github.com/danskrthewhite/azeroth-character-studio/actions/runs/49101884584) 5/5, [Studio](https://github.com/danskrthewhite/azeroth-character-studio/actions/runs/49101884621) 4/4, [browser appearance and repair](https://github.com/danskrthewhite/azeroth-character-studio/actions/runs/49101884638/job/151041662908) 1/1, [Windows EXE](https://github.com/danskrthewhite/azeroth-character-studio/actions/runs/49101884688/job/151041683292) and [Android APK](https://github.com/danskrthewhite/azeroth-character-studio/actions/runs/49101884688/job/151043877181) 2/2. Android passed on attempt 3 after a WebView closure during capture and a Maven HTTP 429 on retry.

### Retail Orc, Undead, Dwarf and Gnome — CI evidence, 2026-12-13

Implementation tested: `1f231ad794c3c9d2233b09492598cbb9b30f5024`. The implementation diff only adds four independent two-body cases in `.github/workflows/asset-probe.yml`; the existing eight cases and shared validation/renderer remain intact. The four completed jobs report native Retail build `12.1.7.71423`, one race entry per case, distinct default/alternate digests for each body and digest-addressed paths. The existing runner reports and logs contain the source selections and individual checks.

| Race (ID) | Body (ID) | Hair Style option | Default | Verified alternate | Other choices unexported |
| --- | --- | ---: | --- | --- | ---: |
| Orc (2) | Male (3) | 21 | Bald 402 | Topknot 403 | 16 |
| Orc (2) | Female (4) | 27 | Topknot 490 | Tail 491 | 18 |
| Undead (5) | Male (9) | 60 | Bald 940 | Mohawk 941 | 19 |
| Undead (5) | Female (10) | 65 | Wild 1011 | Shaggy 1012 | 17 |
| Dwarf (3) | Male (5) | 32 | Bald 571 | Long 572 | 20 |
| Dwarf (3) | Female (6) | 37 | Thick Braids 654 | Side Buns 655 | 24 |
| Gnome (7) | Male (13) | 82 | Bald 1199 | Wings 1200 | 16 |
| Gnome (7) | Female (14) | 87 | Beehive 1260 | Sprouts 1261 | 18 |

The unexported counts subtract the default and tested alternate from each observed native Hair Style list; they are not failures or evidence of support for those choices. No unavailable alternate was reported for these eight bodies. The shared render smoke reported exact native defaults and alternate frames, animation playback and pose recall, and restored live close-ups. Across 16 same-page restores, all camera position/target/distance errors were zero, each race had two decoded reuse hits, and warm model requests were zero.

| Race | First display ms | First cached M / F ms | Repeated M / F ms | Repeat median / worst ms | Saved clip and time M / F |
| --- | ---: | --- | --- | --- | --- |
| [Orc](https://github.com/danskrthewhite/azeroth-character-studio/actions/runs/49138142572/job/151156585070) | 2981 | 2199 / 2193 | 548 / 463 | 505.5 / 548 | Stand 0.617 s / Stand 0.617 s |
| [Undead](https://github.com/danskrthewhite/azeroth-character-studio/actions/runs/49138142572/job/151156585230) | 3357 | 2328 / 1991 | 585 / 509 | 547 / 585 | Run 0.150 s / Walk 0.250 s |
| [Dwarf](https://github.com/danskrthewhite/azeroth-character-studio/actions/runs/49138142572/job/151156585082) | 4481 | 3095 / 2886 | 783 / 784 | 783.5 / 784 | Stand 0.834 s / Stand 0.834 s |
| [Gnome](https://github.com/danskrthewhite/azeroth-character-studio/actions/runs/49138142572/job/151156585027) | 2839 | 2230 / 2241 | 603 / 611 | 607 / 611 | Stand 0.333 s / Stand 0.333 s |

Hosted CI, not physical-device performance: two repeated samples per race; cache reads and SHA verification remain in the path, while repeated parse time was zero at the probe's reported resolution. These are unequipped character checks and do not establish all combinations, equipment, release availability, or long-session memory behavior. No model, image or other proprietary asset is included in this documentation save. Authorized content delivery remains a separate requirement.

ASTRA verified all 12 [asset jobs](https://github.com/danskrthewhite/azeroth-character-studio/actions/runs/49138142572), five [independent checks](https://github.com/danskrthewhite/azeroth-character-studio/actions/runs/49138142568) and both [prototype builds](https://github.com/danskrthewhite/azeroth-character-studio/actions/runs/49138142689) on `1f231ad`. The [passing Android retry](https://github.com/danskrthewhite/azeroth-character-studio/actions/runs/49138142689/job/151194502984) verified synthetic body and dressed offline restart after earlier WebView, UI automation and Maven failures.

## Authentic Skyborne weapon probe

The asset probe inventories the High Order Skyborne Type 1 skeleton and
revalidates the exact Retail sword against the active client. The drawn
mapping uses the native right palm. The sheathed mapping uses the native
main-hand sheath only when the item declares the matching sheath type and
no weapon-specific transform override. The pinned exporter's EquipmentSlots
table identifies those points as 1 and 26.

The runner keeps the catalogs, GLBs and editor inspection hook local to CI.
A missing mapping needs separate Blood Elf hierarchy and transform evidence
before it can be used on Skyborne. Record unresolved poses individually.

### Install a body for offline use

1. Load a version 1 catalog through **Character catalog**, then select the playable race and body. An assembled catalog includes SHA-256 digests for every model.
2. Select **Install for offline use**. The editor downloads and verifies every exported appearance for the selected body, sharing stored files with the streaming cache by digest. **Ready offline** appears after the files and the catalog snapshot are stored. It reports the combined model and snapshot bytes, excluding browser storage overhead.
3. Reopen Character Studio with the same browser profile and application origin. The installed body loads locally before contacting any provider. Use the existing appearance or native customization picker. To refresh from the provider, load the catalog again and install the new revision. A failed install preserves the previous complete revision.

Each installation retains one body and optionally one saved look. Installing a new look for the same source, race and body replaces that look. A body-only revision replaces its saved gear too. Other bodies remain available. Startup selects the most recently installed complete body. Use the body selector or the installed list to return to another.

Storage uses a JSON tuple of source, race ID and body ID. The first successful second-body install wraps the existing v1 record and new record in an ordered v2 packs array without downloading the old models. Each snapshot is limited to 2 MiB and the combined metadata to 32 MiB. A single atomic metadata write follows verified model storage. Oversized or interrupted updates leave earlier snapshots intact. Payload bytes are per body including its own metadata and unique models. Shared digests count in each body's figure but occupy one cache entry. The figures exclude index overhead, partial downloads and unreferenced files.

Browser storage eviction or clearing site data can remove installed files. The app itself must still be available, such as from its local package or an accessible app origin. This installs character appearances. Equipment catalogs and models have their own delivery paths.

### Skyborne animation provenance

High Order Skyborne Type 1 keeps its own native clips, including sequences inherited
from its native skeleton or resolved through its native alias table. Compare exact
animation ID and variation against Retail Blood Elf Type 1 in the gated asset probe.
A sequence present in native records but absent from the GLB is an export omission,
so it does not qualify as a donor clip.

Only one donor-only sequence may be examined per comparison. Transfer requires one
unambiguous native key or CRC mapping for every animated joint, matching parent chains,
and equivalent native pivots and exported rest transforms. Unsupported mappings stop
the transfer. The browser checks the supported sequence at two fixed samples and checks
the exact original native pose on reset. Any donor appearance is a runner-local test
fixture. The game's models, animation bytes, and screenshots stay on the runner.

The verified comparison covers Forever `wowf` build `1.60.1.71309`, race 95 / body
218, and Retail `wow` build `12.1.7.71319`, Blood Elf race 10 / body 19, both
Type 1. Retail Blood Elf **EmoteDance (ID 69, variation 3)** was absent from the
Skyborne native inventory and was the sole donor tested. All 254 tracks targeted
163 joints with supported mappings. The editor preserved the 395 native menu
entries, showed motion at 20% and 70%, and restored native **Stand (ID 0,
variation 0)** pixel for pixel. The donor clip exists only in the runner-local
fixture. The same [gated job](https://github.com/danskrthewhite/azeroth-character-studio/actions/runs/48093651172/job/147573771980)
passed the Skyborne weapon regression.
