# Checkpoint: equipment information at Items (#406)

## Plan (first part)
Extend the #386 item Info line to cover ordinary weapons, shields and armor. Read the rules from the
game's kind table and native armor rule, and show nothing that identification hides. Sorting comes later.

## Done (2026-12-01)
- `tools/equipment-info.ts`: `selectedInventoryItem` (the Items selector frame, as #386) and
  `selectedEquipmentInformation`. Kind table rows (data.itemKinds, 16 bytes):
  - 0 category: 0 weapon, 1 shield, 2 armor, 10 ammunition;
  - 1 hands;
  - 2-4 dice against large; 9-11 dice against man-sized (checked: long sword 1d8/1d12, two-handed
    sword 1d10/3d6, broad sword 2d4/1d6+1);
  - 5 half attacks a round; 12 range; 13 class mask, tested against the character's +0xb0 (and 0x40
    for +0x9a) as #388 does;
  - 6 protection with 0x80. The native rule is START.EXE 0e22 (1.3): a shield adds it, armor sets
    50 + bonus, so AC = 10 - (p - 50).
- Weight is +0x37 for single items. Stacks leave it out, because the per-item rule is unconfirmed.
- The "Identified" bonus (+0x32) shows only when +0x35 (the hidden bits) is 0, the same test as #386.
- play.js `equipmentSummary` renders the line in #spell-information (`.equipment-info`, under the
  list, left of the #388 weapon choices).
- `npm run verify:equipment-info` (Chrome) covers the sword, shield and banded mail, the cleric's
  short bow (not usable), and the four Chain Mail with one hidden +1 (all the same line). It also checks
  the party has not moved. Screenshots: docs/screenshots/equipment-info/.

## Shop Buy list (#407, first part, 2026-12-01)
- `code.shopBuy`: slice 6 `034f` (1.0) / `0361` (1.3). The stock list is the far pointer at frame
  -0x13 (from ds:676e / 6810), the highlighted index is the word at -0x15 (counted from 0), and the
  buyer is `data.actor` (the Buy routine pays from it).
- `selectedEquipmentInformation` at `ITEMS:BUY…` gives the stock item's line, with `buyer` and
  `readied` (the buyer's readied item of the same kind). The price is stripped from the name.
- `npm run verify:shop-equipment`:
  - a new party at New Phlan's silver shop, every stock row, for two buyers picked with the
    game's own roster;
  - then Chrome from a save at the door. Screenshot: docs/screenshots/equipment-info/shop-buy.png.

## Buyer at the Buy list (#407, 2026-12-01)
- `shopBuyState` (equipment-info.ts): the actor's name and the Buy list's row (frame -0x15); frame
  field `shopBuy` at `ITEMS:BUY`, Enhanced only.
- Page: `#shop-buyer` over the list, "Buyer: NAME  next bUyer". U or a click presses the game's own
  keys one at a time: E (back to the shop menu), End (the game's roster choice: next character),
  B (Buy), then End once per row back to the same row. Each key waits for the game; any other screen
  stops it. Purchases, money and refusals stay the game's.
- `npm run verify:shop-equipment` (Chrome) checks the keys, the new buyer and the same row.

## Hands in use at a shop (2026-12-01, #407)
- For a weapon or shield at a shop's Buy list, the line ends "Hands in use: N (Flail, Shield)": the
  buyer's readied items whose kind table byte 1 (hands) is not 0, in list order. It states the tables'
  facts only; the game's own Ready decides what can be readied. `check-shop-equipment.mjs` checks the
  readied weapon is listed, armor gets no hands line, and the page line in Chrome.

## Next steps
- Presentation-only sorting (readied first, then category), keeping native order and selection.
- (Done 2026-12-01) The line sits at the frame's foot (bottom 9%), below the 16th row of a full list,
  so no list covers it; screenshots refreshed.
- Packaged: the Items line passes in the staged Linux app (tools/web/check-packaged-features.mjs). Race limits on use (if any in the tables) not shown.
