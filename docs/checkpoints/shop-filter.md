# Buy list filter (#525)

Done. A shop's Buy (slice 6 0361 in 1.3, 034f in 1.0) calls its selector (slice 6 0030), which formats
the stock in `data.treasureItems`, runs the game's list menu and returns the chosen item pointer (not a
row number). tools/shop-filter.ts wraps the selector only when called from Buy: it relinks the stock
(and the list head) to the wanted kind and, with Usable, to what the buyer can ready (kind table byte 13
& record +0xb0, the game's Ready test in slice 19 162a), then restores every link as the selector
returns, before Buy charges. Kinds: category 0 kinds 0..40 except darts (9) Melee, other weapons Ranged;
category 10 with damage dice Ammo; 1 and 2 Armor; the rest Misc.

The page sends the filter in the options words (shop-melee, shop-usable) and leaves and reopens Buy
(e, b) to apply it; F steps the kind, S toggles Usable. Coins: the game makes change from the pool, so
the verify buys one dagger first, then compares the coins spent with and without the filter.

Checks: `npm run verify:shop-filter` (runner) passes; Chrome part added to check-shop-equipment.
