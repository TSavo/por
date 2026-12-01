# Alt+number opens items checkpoint (#520)

Done 2026-12-01. Page only: tools/alt-items.mjs reads the frame's text (the party list's highlighted row
via mouse-play's highlightedList, the "Name AC HP" heading skipped; a View word on the command line) and
gives the game's own keys: Home or End to the member, v, i. play.js sends them on Alt+1..8 (event.code
Digit/Numpad, so Option works on a Mac) and remembers the command row it came from; Escape sends the
game's Escape until that row is back. Fights, conversations and Camp's Magic/Alter have no View: no keys.
Checks: tools/verify-alt-items.mjs (runner: exploring members 4, 1, 6 and Camp member 3, each sheet named,
Exit back) and tools/web/check-alt-items.mjs (Chrome: Alt+3 exploring, Alt+1 at Camp, Escape back).
Next: the training hall and loot screens are covered by the same View test but not replayed yet.
