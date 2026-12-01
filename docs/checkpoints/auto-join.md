# Checkpoint: Auto Join (#405)

## Plan
Find the game's own Join and call it, instead of writing a new one. Join only where the player could
press Join themselves, and only stacks that are fully identical. Keep the readied stack, and leave
overflow past 255 in its own stack.

## Done (2026-12-01)
- Native Join: slice 19 `189d` (1.3) / `18a2` (1.0), bound as `code.joinItems`. It takes the selected
  item; every other item of `data.actor` with quantity (+0x39) > 0 and equal +2e..+33, +36 and word +37,
  and +3c < 2, joins it up to 255. Overflow stays in the other stack, which then takes the rest. Taken
  stacks are freed with 0xba:1509 (1.3) / 0x10a:0x75 (1.0).
- The native comparison checks +3c, +3d and +3e of the other item against itself (an original slip),
  so `tools/auto-join.ts` skips any group whose members differ there (charges and the like).
- A group with two readied stacks is skipped. Otherwise the readied stack is the one selected, so it
  stays readied. A group already at ceil(total/255) stacks is left alone.
- When: Enhanced only (`POR_AUTO_JOIN=off` disables it), outside combat, while the View sheet waits
  for a key. View is the way to Items, and the sheet holds no item pointers. Then `rebuildEquipment`.
  Weapon designations (#388) of a copy that joined point at the copy that remains.
- Checks: `npm run verify:auto-join`:
  - `tools/verify-auto-join.ts` covers overflow, the readied stack, magic, charges, two readied stacks,
    non-stacks and full stacks, on 1.0 and 1.3 data;
  - `tools/web/check-auto-join.mjs` (Chrome) shows split arrows as one stack at Items, and the save
    holds 20.

## At menus that offer View (2026-12-01)
- Plan: the player can pick any member and View, Items, Join from the exploring prompt, Camp and a shop
  or temple menu, which hold no item pointers. So Auto Join runs there for the whole party
  (`offersView` in tools/live-input.ts), and a purchase, a trade or loot is joined as soon as the game
  is back at one of those menus.
- Check: `tools/verify-auto-join-menus.mjs` buys 10 Arrows twice at the arms shop: Enhanced shows one
  stack of 20 at the shop menu, Classic two of 10, the same money spent. The Chrome check now sees the
  split arrows joined at the exploring prompt after loading.

## Packaged (2026-12-01)
- `tools/web/check-packaged-features.mjs` on the staged Linux app: the split arrows are one stack of 20.
  Evidence in qa/electron-features-*.
