# Repeated spells with a count checkpoint (#523)

2026-12-01. Spell lists are built by slice 22 059c (by type: 0 memorized, 5 being memorized, 1 known,
2 item, 3/6 scroll, 4 memorizable) through 028d, which appends 0x2e-byte rows to data.activeSpellList
(text +0, heading flag +0x29, next far +0x2a) with a heading when the level changes, the ids in
data.activeSpellIds (21 bytes) and scroll items in data.activeSpellItems (far each). The selector
(slice 22 008a) returns the chosen row's id (and item for type 3) and frees the rows at 0279.
tools/spell-counts.ts wraps the selector (procs and near tables): at entry it merges repeated ids (first
row reads "Name (xN)", emptied headings dropped, ids and items closed up); a far-call observer at the
0279 free puts every link, text, id and item back first. Enhanced only; POR_SPELL_COUNTS=off stops it.
Check: tools/verify-spell-counts.mjs (Camp Cast list merged vs the game's rows; casting Detect Magic
spends one copy; Sleep in a fight from the merged row draws the same dice as from the game's row).
