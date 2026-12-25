# People and pit equipment: sources

Everything here is CC0 or made for this project. No code from any of these sources is run or shipped; the scripts in
`scripts/blender/people/` read their files as plain data.

| Shipped in | What it comes from | Author | Source | Licence |
|---|---|---|---|---|
| crew, staff, crowd | MakeHuman base mesh, body targets, game-engine skeleton and skin weights | MakeHuman team: Data Collection AB, Joel Palmius, Jonas Hauquier | [mpfb2](https://github.com/makehumancommunity/mpfb2), `src/mpfb/data` (LICENSE.md, section C) | CC0 1.0 |
| crew, staff, crowd | shoes02 (crew boots, staff, crowd), shoes05 (crowd) | MakeHuman team | [system assets pack](https://static.makehumancommunity.org/assets/assetpacks/makehuman_system_assets.html) | CC0 |
| staff, crowd | male_casualsuit01 with its texture and normal map | MakeHuman team | system assets pack | CC0 |
| crowd | female_casualsuit01; hair short02, ponytail01, long01, bob01 | MakeHuman team | system assets pack | CC0 |
| staff (middle-aged man), crowd (all) | skins: young and middle-aged caucasian man, old caucasian man, young african man, young and middle-aged caucasian woman, young asian woman | MakeHuman team | system assets pack | CC0 |
| staff, crowd | a plain cap: the shape of `toigo_maga_hat` only, never its print | MargaretToigo (MRT) | [hats01 pack](https://static.makehumancommunity.org/assets/assetpacks/hats01.html) | CC0 |
| staff, crowd | sunglasses, `spamrakuen_sagerfrogs_glasses_01` | spamrakuen | [glasses01 pack](https://static.makehumancommunity.org/assets/assetpacks/glasses01.html) | CC0 |
| crowd | t-shirts `elvs_crude_t-shirt_male`, `joepal_crude_t-shirt_female`; polo `namuhekam_male_polo_shirt` | Elvaerwyn; Joel Palmius; Namuhekam | [shirts01 pack](https://static.makehumancommunity.org/assets/assetpacks/shirts01.html) | CC0 |
| crowd | trousers and shorts, `toigo_wool_pants` | MargaretToigo (MRT) | [pants01 pack](https://static.makehumancommunity.org/assets/assetpacks/pants01.html) | CC0 |

Made here, from nothing: the overalls (cut, draped and baked in `suit.py`, `crew_build.py`), helmet and visor (`helmet.py`),
gloves (grown from the base mesh's hand), knee pads, radio, headset, every piece of equipment (`gear.py`), all poses and the stop itself.

Team and sponsor marks come from `src/client/three/brands.ts`; see its own credits. They belong to their owners and are
shown here on a personal, non-commercial project. Colours and logo places were matched by eye to photographs of the 2026
crews; no photograph is shipped or committed.

A motorcycle helmet from the hats02 pack was tried and dropped: the pack says CC0, but one of its files still carries an
AGPL header and the terms of the model it was based on could not be checked.

## Rebuilding

Blender 5.2, and `cwebp`. `MH_DATA` is a folder holding `mpfb/` (from mpfb2's data folder: `base.obj`,
`basemesh_vertex_groups.json`, `rig.game_engine.json`, `weights.game_engine.json`, `targets/`) and `packs/<pack>/` (the unzipped asset packs).

```
export MH_DATA=/path/to/data; B="blender -b -t 4 --factory-startup --python"; S=scripts/blender/people; O=public/models/people
$B $S/suit.py -- work                   # drapes the cloth, about 10 minutes
$B $S/crew_build.py -- work $O          # crew.bin, crew-n/o/z.webp
$B $S/staff_build.py -- $O              # staff.bin, staff-n/o/z/c.webp
$B $S/gear.py -- $O                     # gear.bin
$B $S/crowd.py -- $O                    # crowd-n/m.webp, about 2 minutes
```
