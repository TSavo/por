# Phlan restoration art — #401 / #500

Five assets delivered using the built-in ImageGen tool on 2026-12-01. The generation prompts and
reference roles are in [prompts.json](prompts.json); final dimensions and SHA-256 hashes are in
[assets.json](assets.json). All original reference files are unchanged.

## River pair

| Poisoned Barren River | Clean Stojanow River |
| --- | --- |
| ![Poisoned river](../../upgrades/new-phlan-river-barren.png) | ![Recovered river](../../upgrades/new-phlan-river-clean.png) |

Both are 352×352, full bleed with no inner frame. Style reference:
[existing river commission illustration](../../upgrades/stojonow-river-council-turnin.png).
The clean image edits the poisoned image: same foreground ring and masonry, buildings, river bend,
far wall, hills and viewpoint. Reviewed the repaired pier, attached boat rope, healthy reeds and
clear water at final gameplay size. Final river files were reduced from generated masters with
high-quality bicubic sampling; the artwork itself was generated/edited by ImageGen.

Manifest keys:
- `scene-illustration:area:0:ecl:a113:cue:river-barren`
- `scene-illustration:area:0:ecl:a129:cue:river-clean`

## Atlas variants

All three plates are 1536×1024 and edit their existing plate directly. Reviewed for consistent
parchment, line work, color, projection, principal landmarks and label legibility.

| Existing plate | Restoration variant |
| --- | --- |
| ![City](../../upgrades/maps/phlan-city-concept-v1.png) | ![Cleared Slums](../../upgrades/maps/phlan-city-slums-cleared-v1.png) |
| ![New Phlan](../../upgrades/maps/new-phlan-concept-v1.png) | ![Liberated New Phlan](../../upgrades/maps/new-phlan-liberated-v1.png) |
| ![Temple](../../upgrades/maps/temple-of-bane-interior-concept-v1.png) | ![Ilmater temple](../../upgrades/maps/temple-of-bane-ilmater-interior-v1.png) |

Slums retains poor housing and the city layout, removes smoke/debris dressing and adds small townsfolk
and a council banner. New Phlan retains buildings, dock footprints and compass, adding celebration
bunting, crowds and three small harbor boats. The temple retains its arches, passages, stairs and
cutaway walls, adding bound-hand Ilmater banners and acolytes tending the halls.

## Checks and integration boundary

- All five PNG dimensions and hashes checked against the delivered files.
- Both river manifest mappings resolve to the intended PNG.
- `npm run art:worklist` regenerated the worklist with all five owner requests marked delivered.
- `npm run verify:art-worklist` passed with zero confirmed cells remaining.
- `npx tsc --noEmit -p .` passed after filling missing local Electron/fflate dependencies.
- Original reference assets have no changes in this PR.

This is an art delivery. It does **not** claim the new scenes or plates have been selected in live
gameplay. #401 retains runtime integration and paired-source before/after verification: dispatch the
two river cues using original text, and select the Atlas variants on the exact commission flags
specified in the worklist. No campaign flags, encounters, services, rewards or resource rules changed.
The historical fallback census printed by the worklist is not fresh gameplay evidence for these assets.

The restoration idea credit remains Talonius / [Brazen Crows](https://github.com/talonius/bc-pool-of-radiance),
as recorded in [the restoration design](../../docs/design/phlan-restoration.md).
