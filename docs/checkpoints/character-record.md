# Checkpoint: character Record (#399)

## Plan (first part)
Count kills, damage dealt and damage taken from the game's own damage routine, keep the counts per
save slot, and show them on a Record page from View. Healing, spells cast and loot come later, each
with its own definition.

## Done (2026-12-01)
- `tools/character-stats.ts` wraps the native damage routine (`code.damageCombatant`: START.EXE 2dc8 in
  1.3, slice 25 2266 in 1.0). It takes `(target far pointer, damage byte)`. The routine runs unchanged,
  and the wrapper only reads, before and after the call.
- Definitions:
  - damage is the routine's damage argument: what the report says ("hitting for N"), overkill
    included;
  - taken is damage to a party member (team +0x10e = 0) from anything;
  - dealt is damage on the actor's turn in battle (gameState 5) to the other side; friendly fire and
    effects on one's own turn are never dealt;
  - a kill is a target of the other side that was Okay (+0x10c = 0) before the blow and not after it.
- A developer's win (`:win-combat`) runs inside `withoutStatistics` and counts for no one.
- Keyed by `weaponCharacterKey` (name, race, +0x9e). Stored in `SaveEnhancements.statistics` per slot.
  Loading restores it exactly; a legacy slot starts at zero.
- Page: `#record-command` (R) under the portrait on View, and the `#character-record` page with
  `Record: Exit`.
- Checks: `npm run verify:character-record`:
  - `tools/verify-character-stats.ts` drives the native routine directly: kills, overkill, a blow on
    a downed target, the enemy's turn, friendly fire, traps, developer wins, restore and legacy;
  - `tools/web/check-character-record.mjs` (Chrome) replays walk-kobold-king. ALDA 1 and DORN 4 to
    the boar are counted once each, the developer wins not at all, and the Record page matches the
    traced events. `POR_TRACE_STATISTICS=1` prints each counted call.

## Healing (2026-12-01)
- The heal routine (`code.healCharacter`, slice 24 175d in both versions) is wrapped the same way. It
  takes `(record far pointer, amount, flag)`, and the wrapper counts the hit points it actually added.
- Healing received (`mended`) is any party member's gain, Rest included. Healing given (`healed`) goes
  to the actor, except when the caller is slice 20 (the Rest's natural healing).
- The unit check covers healing capped at the maximum and Rest healing. Older records read the new
  fields as 0.

## Next steps
- Roster import/export (spell plans' roster handling) so a character's record follows it between parties.
- Spells actually cast, loot. Each needs its native hook and a definition.
- A replay with a real kill in Chrome (this route's other fights are developer wins).
