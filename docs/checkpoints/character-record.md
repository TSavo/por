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

## Spells cast (2026-12-01)
- The casting routine (`code.castingSpell`, slice 22 0c20 in 1.3, 0c14 in 1.0) calls entry 0 of the
  spell effect table (`data.spellEffects`, ds:0x6b84 / 0x6a78) to aim; when a target was chosen it
  stores the spell in `data.castSpell` (ds:0x681b / 0x6779) and calls the spell's own entry
  (1.3 0ebd). The wrapper on the routine watches far calls while it runs (chained onto the
  adventure log's observer, put back after) and counts that call for the actor, unless the
  routine's item flag (`data.usingSpellItem`) says a wand or scroll is the source.
- Not counted: a cast given up at the aim, a refused cast, an enemy's spell. The unit check runs the
  native routine with stand-ins for the aim and the effect, on both versions.

## Items looted (2026-12-01)
- Treasure's Take Items is slice 5 0c06 (0bca in 1.0). It loops on its list selector (near 0b14 /
  0ade); for Take it calls the give routine (slice 6 0239 in 1.3: the actor gets a copy, unless too
  heavy or too many items), then unlinks the item from `data.treasureItems` (ds:0x6810 / 0x676e) and
  frees it. The wrapper counts the items that left the list for the actor. It is a near-call target,
  so it is wrapped in the slice's own table (shared by every CPU; it counts for the one installed last).
- Money is not counted: five coin kinds, pooled and shared, with no total the game keeps.
- Unit check: the native Take Items with a stand-in selector (Take, then Exit) on both versions.

## The roster (2026-12-01)
- When the game writes a character's .CHA to the roster (Remove, a new character), the campaign's
  Record for that character (name, race, age key) goes into the roster's enhancements beside the
  spell plans (`save:roster` -> `enhancements.statistics`). When the game reads a .CHA from the roster
  (Add), the Record comes with it unless this campaign already keeps one for that character.
- `tools/verify-character-stats.ts` checks the round trip and that a campaign's own Record wins.
- `tools/verify-record-roster.mjs` plays it through the game's menus (2026-12-01): BROTHER SEAN casts
  Bless in camp, is removed at the magic-users' trainer (roster.json keeps his Record), and in a new
  campaign with no save, Add at the opening menu brings his Spells cast 1 back to View's Record.

## A real kill in Chrome (2026-12-02)
- `tools/web/check-record-kill.mjs` (`npm run verify:record-kill`): the thrown-axe fixture's kobolds,
  every turn Quick, so the game plays the whole fight (11 kills). At the treasure each member's View
  (reached with tools/alt-items.mjs's Home/End and View) sends a Record whose Kills, Damage dealt and
  Damage taken equal the game's own damage reports (POR_TRACE_STATISTICS), the Record panel shows them,
  and the members' kills add up to the fight's. Screenshot docs/screenshots/character-record/record-kills.png.

## Next steps
- None open.
