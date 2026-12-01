# Item sort (#406, second part)

## What it does
- Enhanced View sheet, out of battle: a sOrt command (O, since S is the game's Spells) beside Record, styled as the game's commands, when the viewed character's
  items are not already in the sorted order. It relinks the native item list (`tools/item-sort.ts`):
  readied first, then by the kind table's category (`data.itemKinds` byte 0): weapons (0),
  ammunition (10), shields (1), armor (2), then other categories by number. Stable within a group.
- Only links move: the head at record +0xc8 and each item's next at +0x2a. Every item keeps its
  address and bytes, so readied state, quantities and charges are untouched. The count at +0xc7 is
  unchanged. Bonuses (+0x32), hidden bits (+0x35) and curses (+0x36) are never read.
- The runner command `:sort-items` is accepted only when the frame offers `itemSort`; it logs
  `POR_ITEM_SORT n`.

## Decision
- The issue prefers presentation-only sorting. The game draws Items from its own list, so the order
  shown is the list's order; reordering the list is the only way to show it without replacing the
  native Items screen. Sorting is an explicit command, as the game's own Join changes the list, and
  the original order is not kept (acquisition order has no rule meaning the game tests).

## Checks
- `npx tsx tools/verify-item-sort.ts` (1.3 and 1.0 via POR_GAMEDATA): order, stability, idempotence,
  bytes unchanged, nothing offered when already sorted.
- `npm run verify:item-sort`: Chrome, slot H, AELAR's four items, Items order and the saved order.
  Screenshots in docs/screenshots/item-sort.

## Next steps
- Native order toggle, if players ask for it (needs a stored acquisition order per item).
