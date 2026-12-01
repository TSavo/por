# Whole battlefield checkpoint (#517)

Done 2026-12-01. tools/battlefield-overview.ts reads the arena map (arena record + 7, 50 by 25, terrain
cost >= 16 drawn as walls, 0x1e clouds, 0 outside) and the combat list (data.combatCreatures /
combatLocations; status 2 and 8 not shown, 4-7 fallen; team 0 the party; data.actor the turn) at prompts
in a fight, Enhanced (POR_BATTLEFIELD=off stops it). tools/battlefield-panel.mjs draws it; F6 toggles,
Settings "Whole battlefield" remembers (localStorage por.battlefield.v1).
Check: tools/web/check-battlefield.mjs (the turn's combatant is at the Move preview's square).
Next: invisible monsters are not yet filtered by an effect test; PoR's fights rarely have them.
