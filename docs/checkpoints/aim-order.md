# Aim at enemies first checkpoint (#518)

Done 2026-12-01. Aim (slice 13 3558; 352c in 1.0) asks 32e6 (32c3; `code.aimTargetList`) for its target
list: the game's Pathing.BuildTargetList around the combatant, nearest first, copied into the aiming frame
(count bp-0xda, 3-byte rows from bp-0xd8, combatant row first). Next and Prev (3389) step through it from
row 1, which is the combatant itself in the original. tools/aim-order.ts wraps 32e6 in slice 13's near table
and, Enhanced, reorders the rows after the game builds them: the wanted side first (team +0x10e differs
for an attack or a spell whose table target is 0; same team for target 2 or 4), starting at the combat
record's target (+0x108 -> +0xa), and sets the count to that side. No one on that side: the game's list.
Settings "Aim at enemies first" (localStorage por.aim-enemies.v1) is sent as X-POR-Options-Off
"aim-enemies", told to the runner as `:options aim-enemies|`; POR_AIM_ORDER=off also stops it.
Checks: tools/verify-aim-order.ts (hand-built arenas) and tools/verify-aim-order-live.mjs (a fight by
hand: Enhanced opens on the nearest kobold; off opens on PHINEAS; attacking the same kobold both ways drew
the same 52 dice and left the same screen).
The harness's `target` and `combatants` stop when Next comes round to the first one shown.
